import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import * as argon2 from 'argon2';
import prisma from '../../lib/prisma.js';
import { phoneField, normalizePhone } from '../../lib/phone.js';

const logMemberAudit = (tx: any, data: {
  actor: any;
  action: string;
  shopId: string;
  shopName?: string | null;
  memberUserId: string;
  memberName?: string | null;
  memberEmail?: string | null;
  extra?: Record<string, unknown>;
}) =>
  tx.auditLog.create({
    data: {
      actorUserId: data.actor?.id ?? null,
      actorEmail: data.actor?.email ?? null,
      action: data.action,
      resource: `shop:${data.shopId}`,
      metadata: {
        shopId: data.shopId,
        shopName: data.shopName ?? null,
        memberUserId: data.memberUserId,
        memberName: data.memberName ?? null,
        memberEmail: data.memberEmail ?? null,
        actorName: data.actor?.name ?? null,
        ...data.extra,
      } as any,
    },
  });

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

const addMemberSchema = z.object({
  userId: z.string().min(1),
});

const registerMemberSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: phoneField,
  password: z.string().min(8),
});

const memberCandidateQuery = z.object({
  q: z.string().min(1),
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
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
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
            phone: true,
            active: true,
            mustChangePassword: true,
            createdAt: true,
          },
        },
        createdBy: { select: { id: true, name: true, email: true, platformRole: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    reply.send({
      members: memberships.map((membership: any) => ({
        membershipId: membership.id,
        userId: membership.user.id,
        name: membership.user.name,
        email: membership.user.email,
        phone: membership.user.phone ?? null,
        role: membership.role,
        membershipActive: membership.active,
        userActive: membership.user.active,
        mustChangePassword: Boolean(membership.user.mustChangePassword),
        createdAt: membership.createdAt,
        addedBy: membership.createdBy
          ? {
              id: membership.createdBy.id,
              name: membership.createdBy.name,
              email: membership.createdBy.email,
              platformRole: membership.createdBy.platformRole ?? null,
            }
          : null,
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
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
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
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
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

    // Membership deactivation is shop-scoped only: User.active belongs
    // exclusively to account-level suspension (Super Admin). A seller who
    // belongs to other shops keeps their account active and their other
    // memberships untouched.
    if (payload.active !== undefined) {
      await prisma.userShopAccess.update({
        where: { id: membership.id },
        data: { active: payload.active },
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

  // Search registered users the owner can add as SELLER members. Returns
  // minimal fields only — never password hashes or tokens.
  fastify.get('/shops/:shopId/member-candidates', {
    schema: {
      tags: ['Team'],
      summary: 'Search users eligible to join the shop',
      description: 'Owner-only. Searches registered users by name or email and flags existing memberships in this shop. SUPERADMIN platform accounts are excluded.',
      params: {
        type: 'object',
        required: ['shopId'],
        properties: { shopId: { type: 'string' } },
      },
      querystring: {
        type: 'object',
        required: ['q'],
        properties: { q: { type: 'string', minLength: 1 } },
      },
      response: {
        200: { type: 'object', properties: { candidates: { type: 'array' } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const params = shopIdParam.parse(request.params);
    const query = memberCandidateQuery.parse(request.query);
    await fastify.requireShopRole(params.shopId, ['OWNER'])(request, reply);

    const users = await prisma.user.findMany({
      where: {
        platformRole: { not: 'SUPERADMIN' },
        OR: [
          { name: { contains: query.q, mode: 'insensitive' } },
          { email: { contains: query.q, mode: 'insensitive' } },
        ],
      },
      include: {
        memberships: {
          where: { shopId: params.shopId },
          select: { role: true, active: true },
        },
      },
      orderBy: { name: 'asc' },
      take: 20,
    });

    reply.send({
      candidates: users.map((user: any) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        active: user.active,
        existingMembership: user.memberships[0]
          ? { role: user.memberships[0].role, active: user.memberships[0].active }
          : null,
      })),
    });
  });

  // Add an existing registered user as a SELLER member of the owner's shop.
  // Owners can never create OWNER memberships or add SUPERADMIN accounts.
  fastify.post('/shops/:shopId/members', {
    schema: {
      tags: ['Team'],
      summary: 'Add an existing user as a seller',
      description: 'Creates a SELLER membership for an existing user in the owner\'s shop. Owner-only; duplicate memberships are rejected.',
      params: {
        type: 'object',
        required: ['shopId'],
        properties: { shopId: { type: 'string' } },
      },
      body: {
        type: 'object',
        required: ['userId'],
        properties: { userId: { type: 'string' } },
      },
      response: {
        201: { type: 'object', properties: { member: { type: 'object', additionalProperties: true } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const params = shopIdParam.parse(request.params);
    await fastify.requireShopRole(params.shopId, ['OWNER'])(request, reply);
    const payload = addMemberSchema.parse(request.body);
    const actor = (request as any).user;

    const shop = await prisma.shop.findUnique({ where: { id: params.shopId } });
    if (!shop) {
      reply.code(404).send({ error: 'Not Found', message: 'Shop not found.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: payload.userId } });
    if (!user) {
      reply.code(404).send({ error: 'Not Found', message: 'User not found.' });
      return;
    }
    if (user.platformRole === 'SUPERADMIN') {
      reply.code(403).send({ error: 'Forbidden', message: 'Superadmin accounts cannot be added as shop members.' });
      return;
    }
    if (!user.active) {
      reply.code(400).send({ error: 'Bad Request', message: 'This user account is deactivated.' });
      return;
    }

    const existing = await prisma.userShopAccess.findUnique({
      where: { userId_shopId: { userId: user.id, shopId: params.shopId } },
    });
    if (existing) {
      reply.code(409).send({ error: 'Conflict', message: `${user.name} already has a membership in this shop.` });
      return;
    }

    const member = await prisma.$transaction(async (tx: any) => {
      const created = await tx.userShopAccess.create({
        data: { userId: user.id, shopId: params.shopId, role: 'SELLER', createdByUserId: actor?.id ?? null },
      });
      await logMemberAudit(tx, {
        actor,
        action: 'member.added',
        shopId: params.shopId,
        shopName: shop.name,
        memberUserId: user.id,
        memberName: user.name,
        memberEmail: user.email,
        extra: { toRole: 'SELLER' },
      });
      return created;
    });

    reply.code(201).send({
      member: {
        membershipId: member.id,
        userId: user.id,
        name: user.name,
        email: user.email,
        role: 'SELLER',
        membershipActive: member.active,
        userActive: user.active,
      },
    });
  });

  // Register a brand-new user account and add them as a SELLER member of the
  // owner's shop in a single transaction. The initial password is temporary —
  // mustChangePassword forces a secure change on first login.
  fastify.post('/shops/:shopId/members/register', {
    schema: {
      tags: ['Team'],
      summary: 'Register a new seller account',
      description: 'Creates a new user account with a one-time password and a SELLER membership in the owner\'s shop. Owner-only; rolls back if membership creation fails.',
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
          phone: { type: 'string' },
          password: { type: 'string', minLength: 8 },
        },
      },
      response: {
        201: { type: 'object', properties: { member: { type: 'object', additionalProperties: true } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const params = shopIdParam.parse(request.params);
    await fastify.requireShopRole(params.shopId, ['OWNER'])(request, reply);
    const payload = registerMemberSchema.parse(request.body);
    const actor = (request as any).user;
    const email = payload.email.toLowerCase();

    const shop = await prisma.shop.findUnique({ where: { id: params.shopId } });
    if (!shop) {
      reply.code(404).send({ error: 'Not Found', message: 'Shop not found.' });
      return;
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      reply.code(409).send({
        error: 'Conflict',
        message: 'An account with that email already exists. Use Add Existing User instead.',
      });
      return;
    }

    const passwordHash = await argon2.hash(payload.password);

    const member = await prisma.$transaction(async (tx: any) => {
      const user = await tx.user.create({
        data: {
          name: payload.name,
          email,
          phone: normalizePhone(payload.phone),
          passwordHash,
          mustChangePassword: true,
        },
      });

      const created = await tx.userShopAccess.create({
        data: { userId: user.id, shopId: params.shopId, role: 'SELLER', createdByUserId: actor?.id ?? null },
      });

      await logMemberAudit(tx, {
        actor,
        action: 'member.registered',
        shopId: params.shopId,
        shopName: shop.name,
        memberUserId: user.id,
        memberName: user.name,
        memberEmail: user.email,
        extra: { toRole: 'SELLER', source: 'OWNER' },
      });

      return { user, membership: created };
    });

    reply.code(201).send({
      member: {
        membershipId: member.membership.id,
        userId: member.user.id,
        name: member.user.name,
        email: member.user.email,
        role: 'SELLER',
        membershipActive: member.membership.active,
        userActive: member.user.active,
        mustChangePassword: true,
        phone: member.user.phone ?? null,
      },
    });
  });

  // Remove a SELLER membership. The user account and all historical records
  // are preserved; only the shop membership row is deleted. Owners cannot
  // remove owners or themselves through this endpoint.
  fastify.delete('/shops/:shopId/team/:userId', {
    schema: {
      tags: ['Team'],
      summary: 'Remove a seller from the shop',
      description: 'Deletes the SELLER membership without deleting the user account or historical data. Owner-only.',
      params: {
        type: 'object',
        required: ['shopId', 'userId'],
        properties: { shopId: { type: 'string' }, userId: { type: 'string' } },
      },
      response: {
        200: { type: 'object', properties: { removed: { type: 'boolean' } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const params = memberParams.parse(request.params);
    await fastify.requireShopRole(params.shopId, ['OWNER'])(request, reply);
    const actor = (request as any).user;

    const membership = await prisma.userShopAccess.findUnique({
      where: { userId_shopId: { userId: params.userId, shopId: params.shopId } },
      include: { user: { select: { id: true, name: true, email: true } }, shop: { select: { id: true, name: true } } },
    });

    if (!membership || membership.role !== 'SELLER') {
      reply.code(404).send({ error: 'Not Found', message: 'Seller member not found in this shop.' });
      return;
    }

    await prisma.$transaction(async (tx: any) => {
      await tx.userShopAccess.delete({ where: { id: membership.id } });
      await logMemberAudit(tx, {
        actor,
        action: 'member.removed',
        shopId: params.shopId,
        shopName: membership.shop?.name,
        memberUserId: membership.user.id,
        memberName: membership.user.name,
        memberEmail: membership.user.email,
        extra: { fromRole: 'SELLER' },
      });
    });

    reply.send({ removed: true });
  });
};

export default teamRoutes;
