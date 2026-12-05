import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import crypto from 'node:crypto';
import prisma from '../../lib/prisma.js';

const getShopId = (request: any) => {
  const shopId = request.query?.shopId ?? request.body?.shopId ?? request.params?.shopId;
  return typeof shopId === 'string' ? shopId : undefined;
};

const itemCreateSchema = z.object({
  shopId: z.string().min(1),
  productId: z.string().min(1),
  quantity: z.number().int().positive().max(1000),
  costPrice: z.number().nonnegative(),
  sellingPrice: z.number().nonnegative().optional(),
  createdByUserId: z.string().optional(),
});

const itemStatusSchema = z.object({
  shopId: z.string().min(1),
  status: z.enum(['IN_STOCK', 'SOLD', 'RETURNED', 'DAMAGED', 'LOST']),
  reason: z.string().optional(),
});

// Each physical item gets an opaque, non-guessable QR payload. It contains only
// a random reference — never prices, tokens, or other sensitive data.
const generatePublicIdentifier = () =>
  `ITEM-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;

const generateUniqueQrCode = () =>
  `QR-${crypto.randomUUID().replace(/-/g, '').slice(0, 32).toUpperCase()}`;

// Sellers may resolve items by QR for sales, but must never receive cost
// price or staff details. Owners receive the full record.
const sanitizeItemForSeller = (item: any) => {
  if (!item || typeof item !== 'object') return item;
  const { costPrice, createdBy, ...rest } = item;
  return rest;
};

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002';

const itemsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/items', {
    schema: {
      tags: ['Items'],
      summary: 'List items in shop',
      description: 'Returns all items in a shop, optionally filtered by lifecycle status.',
      querystring: {
        type: 'object',
        required: ['shopId'],
        properties: {
          shopId: { type: 'string' },
          status: { type: 'string', enum: ['IN_STOCK', 'SOLD', 'RETURNED', 'DAMAGED', 'LOST'] },
        },
      },
      response: {
        200: { type: 'object', properties: { items: { type: 'array' } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const shopId = getShopId(request);
    if (!shopId) {
      reply.code(400).send({ error: 'Bad Request', message: 'shopId is required.' });
      return;
    }

    await fastify.requireShopRole(shopId, ['OWNER'])(request, reply);
    const status = (request.query as any)?.status as string | undefined;

    const items = await prisma.item.findMany({
      where: {
        shopId,
        ...(status ? { status: status as any } : {}),
      },
      include: {
        product: true,
      },
      orderBy: { registeredAt: 'desc' },
    });

    reply.send({ items });
  });

  fastify.post('/items', {
    schema: {
      tags: ['Items'],
      summary: 'Register physical items',
      description: 'Registers one or more physical items for an existing product in the authorized shop.',
      body: {
        type: 'object',
        required: ['shopId', 'productId', 'quantity', 'costPrice'],
        properties: {
          shopId: { type: 'string' },
          productId: { type: 'string' },
          quantity: { type: 'integer', minimum: 1, maximum: 1000 },
          costPrice: { type: 'number' },
          sellingPrice: { type: 'number' },
          createdByUserId: { type: 'string' },
        },
      },
      response: {
        201: { type: 'object', properties: { items: { type: 'array' }, count: { type: 'integer' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const payload = itemCreateSchema.parse(request.body);
    await fastify.requireShopRole(payload.shopId, ['OWNER'])(request, reply);
    const requestUser = (request as any).user as any;
    if (!requestUser) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
      return;
    }

    const product = await prisma.product.findFirst({ where: { id: payload.productId, shopId: payload.shopId } });
    if (!product) {
      reply.code(404).send({ error: 'Not Found', message: 'Product not found in the selected shop.' });
      return;
    }

    // Retry the whole batch on the (astronomically rare) unique-constraint
    // collision so one bad draw cannot fail the entire registration.
    const MAX_ATTEMPTS = 3;
    let created: any[] = [];
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      try {
        created = await prisma.$transaction(async (tx: any) => {
          const records: any[] = [];
          for (let index = 0; index < payload.quantity; index += 1) {
            const item = await tx.item.create({
              data: {
                shopId: payload.shopId,
                productId: payload.productId,
                publicIdentifier: generatePublicIdentifier(),
                uniqueQrCode: generateUniqueQrCode(),
                costPrice: payload.costPrice,
                sellingPrice: payload.sellingPrice ?? product.defaultSellingPrice,
                createdByUserId: payload.createdByUserId ?? requestUser.id,
                status: 'IN_STOCK',
              },
              include: { product: true },
            });

            records.push(item);
          }

          return records;
        });
        break;
      } catch (error) {
        if (!isUniqueViolation(error) || attempt === MAX_ATTEMPTS - 1) {
          throw error;
        }
      }
    }

    reply.code(201).send({ items: created, count: created.length });
  });

  fastify.get('/items/:itemId', {
    schema: {
      tags: ['Items'],
      summary: 'Get item details',
      description: 'Returns item details and product context for a shop-scoped item.',
      params: {
        type: 'object',
        required: ['itemId'],
        properties: { itemId: { type: 'string' } },
      },
      querystring: {
        type: 'object',
        required: ['shopId'],
        properties: { shopId: { type: 'string' } },
      },
      response: {
        200: { type: 'object', properties: { item: { type: 'object', additionalProperties: true } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const { itemId } = request.params as { itemId: string };
    const shopId = getShopId(request);
    if (!shopId) {
      reply.code(400).send({ error: 'Bad Request', message: 'shopId is required.' });
      return;
    }

    await fastify.requireShopRole(shopId, ['OWNER'])(request, reply);
    const item = await prisma.item.findFirst({
      where: { id: itemId, shopId },
      include: {
        product: true,
        createdBy: { select: { id: true, name: true, email: true } },
      },
    });

    if (!item) {
      reply.code(404).send({ error: 'Not Found', message: 'Item not found.' });
      return;
    }

    reply.send({ item });
  });

  fastify.patch('/items/:itemId/status', {
    schema: {
      tags: ['Items'],
      summary: 'Update item lifecycle status',
      description: 'Moves an item between lifecycle statuses such as IN_STOCK, SOLD, RETURNED, and DAMAGED.',
      params: {
        type: 'object',
        required: ['itemId'],
        properties: { itemId: { type: 'string' } },
      },
      body: {
        type: 'object',
        required: ['shopId', 'status'],
        properties: {
          shopId: { type: 'string' },
          status: { type: 'string', enum: ['IN_STOCK', 'SOLD', 'RETURNED', 'DAMAGED', 'LOST'] },
          reason: { type: 'string' },
        },
      },
      response: {
        200: { type: 'object', properties: { item: { type: 'object', additionalProperties: true } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const { itemId } = request.params as { itemId: string };
    const payload = itemStatusSchema.parse(request.body);
    await fastify.requireShopRole(payload.shopId, ['OWNER'])(request, reply);
    const requestUser = (request as any).user as any;
    if (!requestUser) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
      return;
    }

    const item = await prisma.item.findFirst({
      where: { id: itemId, shopId: payload.shopId },
    });

    if (!item) {
      reply.code(404).send({ error: 'Not Found', message: 'Item not found.' });
      return;
    }

    const nextStatus = payload.status;
    const updateData: any = { status: nextStatus };
    if (nextStatus === 'SOLD') {
      updateData.soldAt = new Date();
    }
    if (nextStatus === 'RETURNED') {
      updateData.soldAt = item.soldAt ?? item.soldAt;
    }

    const updated = await prisma.item.update({
      where: { id: itemId },
      data: updateData,
      include: { product: true },
    });

    await prisma.inventoryMovement.create({
      data: {
        shopId: payload.shopId,
        itemId: item.id,
        fromStatus: item.status,
        toStatus: nextStatus,
        reason: payload.reason ?? 'Status update',
        performedByUserId: requestUser.id,
      },
    });

    reply.send({ item: updated });
  });

  fastify.get('/items/by-qr-code', {
    schema: {
      tags: ['Items'],
      summary: 'Lookup item by QR code',
      description: 'Finds an item by its unique QR code within a shop.',
      querystring: {
        type: 'object',
        required: ['qrCode', 'shopId'],
        properties: {
          qrCode: { type: 'string' },
          shopId: { type: 'string' },
        },
      },
      response: {
        200: { type: 'object', properties: { item: { type: 'object', additionalProperties: true } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const { qrCode, shopId } = request.query as { qrCode: string; shopId: string };
    if (!qrCode || !shopId) {
      reply.code(400).send({ error: 'Bad Request', message: 'qrCode and shopId are required.' });
      return;
    }

    await fastify.requireShopAccess(shopId)(request, reply);
    
    const item = await prisma.item.findFirst({
      where: { 
        uniqueQrCode: qrCode,
        shopId,
      },
      include: {
        product: true,
        createdBy: { select: { id: true, name: true, email: true } },
      },
    });

    if (!item) {
      reply.code(404).send({ error: 'Not Found', message: 'Item not found with this QR code.' });
      return;
    }

    const role = (request as any).user?.currentShopRole;
    reply.send({ item: role === 'SELLER' ? sanitizeItemForSeller(item) : item });
  });
};

export default itemsRoutes;
