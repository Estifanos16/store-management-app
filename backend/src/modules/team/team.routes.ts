import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import * as argon2 from 'argon2';
import prisma from '../../lib/prisma.js';

const shopIdParam = z.object({ shopId: z.string().min(1) });
const memberParams = z.object({ shopId: z.string().min(1), userId: z.string().min(1) });

const createSellerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8),
});

const updateMemberSchema = z.object({
  name: z.string().min(2).optional(),
  email: z.string().email().optional(),
  active: z.boolean().optional(),
});

// Seller accounts are always created with the SELLER role and
// mustChangePassword=true — the owner can never create another owner or
// choose the shop (the shopId comes from the verified URL param).
const teamRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/shops/:shopId/team', {
    schema: {
      tags: ['Team'],
      summary: 'List shop team members',
      description: 'Returns users with an active membership in the shop. Owner-only.',
      params: {
        type: 'object',
        required: ['shopId'],
        properties: { shopId: { type: 'string' } },
      },
      response: {
        200: { type: 'object', properties: { members: { type: 'array' } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const params = shopIdParam.parse(request.params);
    await fastify.requireShopRole(params.shopId, ['OWNER'])(request, reply);

    const memberships = await prisma.userShopAccess.findMany({
      where: { shopId: params.shopId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            active: true,
            mustChangePassword: true,
            createdAt: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    reply.send({
      members: memberships.map((membership: any) => ({
        userId: membership.user.id,
        name: membership.user.name,
        email: membership.user.email,
        role: membership.role,
        membershipActive: membership.active,
        userActive: membership.user.active,
        mustChangePassword: Boolean(membership.user.mustChangePassword),
        createdAt: membership.createdAt,
      })),
    });
  });

  fastify.post('/shops/:shopId/sellers', {
    schema: {
      tags: ['Team'],
      summary: 'Create a seller account',
      description: 'Creates a SELLER user with a one-time password and membership in the owner\'s shop. Owner-only; the seller must change the password on first login.',
      params: {
        type: 'object',
        required: ['shopId'],
        properties: { shopId: { type: 'string' } },
      },
      body: {
        type: 'object',
        required: ['name', 'email', 'password'],
        properties: {
          name: { type: 'string', minLength: 2 },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
        },
      },
      response: {
        201: { type: 'object', properties: { member: { type: 'object', additionalProperties: true } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
        409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const params = shopIdParam.parse(request.params);
    await fastify.requireShopRole(params.shopId, ['OWNER'])(request, reply);
    const payload = createSellerSchema.parse(request.body);
    const email = payload.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      reply.code(409).send({ error: 'Conflict', message: 'An account with that email already exists.' });
      return;
    }

    const shop = await prisma.shop.findUnique({ where: { id: params.shopId } });
    if (!shop) {
      reply.code(404).send({ error: 'Not Found', message: 'Shop not found.' });
      return;
    }

    // Hash outside the transaction to keep it short; role and shop are fixed
    // server-side so the client cannot escalate privileges or pick a shop.
    const passwordHash = await argon2.hash(payload.password);

    const member = await prisma.$transaction(async (tx: any) => {
      const user = await tx.user.create({
        data: {
          name: payload.name,
          email,
          passwordHash,
          mustChangePassword: true,
          memberships: {
            create: [{ shopId: params.shopId, role: 'SELLER' }],
          },
        },
      });

      return tx.userShopAccess.findFirst({
        where: { userId: user.id, shopId: params.shopId },
      });
    });

    reply.code(201).send({
      member: {
        userId: member?.userId,
        role: 'SELLER',
        name: payload.name,
        email,
        mustChangePassword: true,
      },
    });
  });

  fastify.patch('/shops/:shopId/team/:userId', {
    schema: {
      tags: ['Team'],
      summary: 'Update a team member',
      description: 'Updates a SELLER member\'s name/email or activates/deactivates their membership. Owner-only; cannot modify owners or change roles.',
      params: {
        type: 'object',
        required: ['shopId', 'userId'],
        properties: { shopId: { type: 'string' }, userId: { type: 'string' } },
      },
      body: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 2 },
          email: { type: 'string', format: 'email' },
          active: { type: 'boolean' },
        },
      },
      response: {
        200: { type: 'object', properties: { member: { type: 'object', additionalProperties: true } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
        409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const params = memberParams.parse(request.params);
    await fastify.requireShopRole(params.shopId, ['OWNER'])(request, reply);
    const payload = updateMemberSchema.parse(request.body);

    const membership = await prisma.userShopAccess.findUnique({
      where: { userId_shopId: { userId: params.userId, shopId: params.shopId } },
      include: { user: { select: { id: true, active: true } } },
    });

    if (!membership || membership.role !== 'SELLER') {
      reply.code(404).send({ error: 'Not Found', message: 'Seller member not found in this shop.' });
      return;
    }

    if (payload.email) {
      const email = payload.email.toLowerCase();
      const conflict = await prisma.user.findFirst({
        where: { email, NOT: { id: params.userId } },
      });
      if (conflict) {
        reply.code(409).send({ error: 'Conflict', message: 'An account with that email already exists.' });
        return;
      }
      await prisma.user.update({ where: { id: params.userId }, data: { email } });
    }

    if (payload.name) {
      await prisma.user.update({ where: { id: params.userId }, data: { name: payload.name } });
    }

    // Sellers are single-shop accounts: toggling the membership also toggles
    // the user record so deactivated sellers cannot log in or call APIs.
    if (payload.active !== undefined) {
      await prisma.$transaction(async (tx: any) => {
        await tx.userShopAccess.update({
          where: { id: membership.id },
          data: { active: payload.active },
        });
        await tx.user.update({
          where: { id: params.userId },
          data: { active: payload.active },
        });
      });
    }

    const updated = await prisma.userShopAccess.findUnique({
      where: { id: membership.id },
      include: { user: { select: { id: true, name: true, email: true, active: true } } },
    });

    reply.send({
      member: {
        userId: params.userId,
        name: updated?.user.name,
        email: updated?.user.email,
        role: 'SELLER',
        membershipActive: updated?.active,
        userActive: updated?.user.active,
      },
    });
  });
};

export default teamRoutes;
