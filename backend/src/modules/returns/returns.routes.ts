import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';

const returnSchema = z.object({
  shopId: z.string().min(1),
  itemId: z.string().min(1),
  reason: z.string().min(3),
});

// Sellers may process returns but must never see cost price or staff details.
const sanitizeItemForSeller = (item: any) => {
  if (!item || typeof item !== 'object') return item;
  const { costPrice, createdBy, ...rest } = item;
  return rest;
};

const returnsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/returns', {
    schema: {
      tags: ['Returns'],
      summary: 'Register a return',
      description: 'Marks a sold item as returned and stores the return reason in the shop context.',
      body: {
        type: 'object',
        required: ['shopId', 'itemId', 'reason'],
        properties: {
          shopId: { type: 'string' },
          itemId: { type: 'string' },
          reason: { type: 'string', minLength: 3 },
        },
      },
      response: {
        201: { type: 'object', properties: { returnRecord: { type: 'object', additionalProperties: true } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const payload = returnSchema.parse(request.body);
    await fastify.requireShopAccess(payload.shopId)(request, reply);
    const requestUser = (request as any).user as any;
    if (!requestUser) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
      return;
    }

    const item = await prisma.item.findFirst({
      where: { id: payload.itemId, shopId: payload.shopId },
    });

    if (!item) {
      reply.code(404).send({ error: 'Not Found', message: 'Item not found.' });
      return;
    }

    if (item.status !== 'SOLD') {
      reply.code(400).send({ error: 'Bad Request', message: 'Only sold items can be returned.' });
      return;
    }

    const record = await prisma.$transaction(async (tx: any) => {
      // Resolve the sale this return belongs to: the item's most recent sale
      // line. This stays correct even if the item is later restocked and sold
      // again, because each return captures the saleId active at return time.
      const saleItem = await tx.saleItem.findFirst({
        where: { itemId: payload.itemId },
        orderBy: { createdAt: 'desc' },
        include: { sale: { select: { id: true, shopId: true, status: true } } },
      });

      if (!saleItem?.sale || saleItem.sale.shopId !== payload.shopId || saleItem.sale.status !== 'COMPLETED') {
        const error = new Error('No completed sale found for this item in this shop.');
        (error as any).statusCode = 400;
        throw error;
      }

      const duplicate = await tx.returnRecord.findFirst({
        where: { itemId: payload.itemId, saleId: saleItem.saleId },
      });
      if (duplicate) {
        const error = new Error('This item has already been returned for that sale.');
        (error as any).statusCode = 409;
        throw error;
      }

      const created = await tx.returnRecord.create({
        data: {
          shopId: payload.shopId,
          saleId: saleItem.saleId,
          itemId: payload.itemId,
          createdByUserId: requestUser.id,
          reason: payload.reason,
          status: 'RETURNED',
        },
      });

      await tx.item.update({
        where: { id: payload.itemId },
        data: { status: 'RETURNED' },
      });

      await tx.inventoryMovement.create({
        data: {
          shopId: payload.shopId,
          itemId: payload.itemId,
          fromStatus: 'SOLD',
          toStatus: 'RETURNED',
          reason: payload.reason,
          performedByUserId: requestUser.id,
        },
      });

      return created;
    });

    reply.code(201).send({ returnRecord: record });
  });

  fastify.get('/returns', {
    schema: {
      tags: ['Returns'],
      summary: 'List return records',
      description: 'Returns recorded item returns for the selected shop.',
      querystring: {
        type: 'object',
        required: ['shopId'],
        properties: { shopId: { type: 'string' } },
      },
      response: {
        200: { type: 'object', properties: { returns: { type: 'array' } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const shopId = (request.query as any)?.shopId as string | undefined;
    if (!shopId) {
      reply.code(400).send({ error: 'Bad Request', message: 'shopId is required.' });
      return;
    }

    await fastify.requireShopAccess(shopId)(request, reply);
    const returns = await prisma.returnRecord.findMany({
      where: { shopId },
      include: { item: true, createdBy: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const role = (request as any).user?.currentShopRole;
    const payload =
      role === 'SELLER'
        ? returns.map((record: any) => ({
            ...record,
            item: sanitizeItemForSeller(record.item),
            createdBy: undefined,
          }))
        : returns;

    reply.send({ returns: payload });
  });

  // Seller-safe list of sold items eligible for return. Returns only the
  // fields the return workflow needs — never costPrice or staff data.
  fastify.get('/returns/eligible-items', {
    schema: {
      tags: ['Returns'],
      summary: 'List items eligible for return',
      description: 'Returns sold items in the shop that can be marked as returned. Available to all shop members; contains no cost or profit data.',
      querystring: {
        type: 'object',
        required: ['shopId'],
        properties: { shopId: { type: 'string' } },
      },
      response: {
        200: { type: 'object', properties: { items: { type: 'array' } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const shopId = (request.query as any)?.shopId as string | undefined;
    if (!shopId) {
      reply.code(400).send({ error: 'Bad Request', message: 'shopId is required.' });
      return;
    }

    await fastify.requireShopAccess(shopId)(request, reply);

    const items = await prisma.item.findMany({
      where: { shopId, status: 'SOLD' },
      select: {
        id: true,
        publicIdentifier: true,
        productId: true,
        status: true,
        soldAt: true,
        product: { select: { id: true, name: true } },
      },
      orderBy: { soldAt: 'desc' },
    });

    reply.send({ items });
  });
};

export default returnsRoutes;
