import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';
import * as argon2 from 'argon2';
import { phoneField, normalizePhone } from '../../lib/phone.js';
import { computeReturnAdjustments } from '../../lib/returnAdjustments.js';

const shopIdParam = z.object({ shopId: z.string().min(1) });
const userIdParam = z.object({ userId: z.string().min(1) });

const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().optional(),
});

const shopStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
});

const userStatusSchema = z.object({
  active: z.boolean(),
});

const addMemberSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(['OWNER', 'SELLER']),
});

const registerMemberSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  phone: phoneField,
  password: z.string().min(8),
  role: z.enum(['OWNER', 'SELLER']),
});

const updateMemberSchema = z.object({
  role: z.enum(['OWNER', 'SELLER']).optional(),
  active: z.boolean().optional(),
});

const membershipParams = z.object({ shopId: z.string().min(1), membershipId: z.string().min(1) });

const usersQuery = paginationQuery.extend({
  role: z.enum(['OWNER', 'SELLER', 'SUPERADMIN']).optional(),
  // 'all' = every non-archived account; 'archived' shows only archived ones.
  status: z.enum(['all', 'active', 'suspended', 'archived']).default('all'),
  verified: z.enum(['verified', 'unverified']).optional(),
});

const auditQuery = paginationQuery.extend({
  action: z.string().optional(),
  q: z.string().optional(),
});

const shopsQuery = paginationQuery.extend({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'all']).default('all'),
});

const announcementSchema = z.object({
  title: z.string().min(3).max(200),
  body: z.string().min(1).max(5000),
  severity: z.enum(['INFO', 'WARNING', 'CRITICAL']).default('INFO'),
  published: z.boolean().default(false),
});

const announcementUpdateSchema = announcementSchema.partial();

const reportsQuery = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

const transactionsQuery = paginationQuery.extend({
  status: z.enum(['COMPLETED', 'PENDING', 'FAILED', 'all']).default('all'),
});

const errorResponses = {
  400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
  401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
  403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
  404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
};

const serializeShop = (shop: any, extra: Record<string, unknown> = {}) => ({
  id: shop.id,
  name: shop.name,
  address: shop.address ?? null,
  phone: shop.phone ?? null,
  currency: shop.currency,
  status: shop.status,
  createdAt: shop.createdAt,
  updatedAt: shop.updatedAt,
  ...extra,
});

// Established verification rule: an account counts as verified when it has
// BOTH email and phone verification, OR when it was registered through the
// SUPERADMIN flow (platform admins vouch for those accounts — there is no
// user-level creator field, so the signal is a membership created by a
// SUPERADMIN, or the account being a platform admin itself).
const isVerifiedUser = (user: any) =>
  (Boolean(user.emailVerifiedAt) && Boolean(user.phone) && Boolean(user.phoneVerifiedAt)) ||
  user.platformRole === 'SUPERADMIN' ||
  (user.memberships ?? []).some((m: any) => m.createdBy?.platformRole === 'SUPERADMIN');

// Prisma `where` fragment matching isVerifiedUser for list filtering.
const verifiedWhere = {
  OR: [
    { emailVerifiedAt: { not: null }, phone: { not: null }, phoneVerifiedAt: { not: null } },
    { platformRole: 'SUPERADMIN' },
    { memberships: { some: { createdBy: { platformRole: 'SUPERADMIN' } } } },
  ],
};

const serializeUser = (user: any) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  phone: user.phone ?? null,
  active: user.active,
  archivedAt: user.archivedAt ?? null,
  emailVerifiedAt: user.emailVerifiedAt ?? null,
  phoneVerifiedAt: user.phoneVerifiedAt ?? null,
  verified: isVerifiedUser(user),
  mustChangePassword: Boolean(user.mustChangePassword),
  platformRole: user.platformRole ?? null,
  memberships: (user.memberships ?? []).map((membership: any) => ({
    membershipId: membership.id,
    shopId: membership.shopId,
    role: membership.role,
    active: membership.active,
    createdAt: membership.createdAt,
    shop: membership.shop
      ? { id: membership.shop.id, name: membership.shop.name, status: membership.shop.status }
      : undefined,
  })),
  membershipCount: user._count?.memberships ?? (user.memberships ?? []).length,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

const adminRoutes: FastifyPluginAsync = async (fastify) => {
  // Every route in this module is platform-level and SUPERADMIN-only.
  fastify.addHook('preHandler', async (request, reply) => {
    await fastify.requireSuperAdmin(request, reply);
  });

  fastify.get('/admin/shops/:shopId', {
    schema: {
      tags: ['Admin'],
      summary: 'View shop details (SUPERADMIN)',
      description: 'Returns full details and activity counts for any shop on the platform. Requires SUPERADMIN.',
      params: { type: 'object', required: ['shopId'], properties: { shopId: { type: 'string' } } },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const params = shopIdParam.parse(request.params);
    const shop = await prisma.shop.findUnique({
      where: { id: params.shopId },
      include: { _count: { select: { memberships: true, products: true, items: true, sales: true } } },
    });
    if (!shop) {
      reply.code(404).send({ error: 'Not Found', message: 'Shop not found.' });
      return;
    }

    const [soldItems, revenue] = await Promise.all([
      prisma.item.count({ where: { shopId: shop.id, status: 'SOLD' } }),
      prisma.sale.aggregate({ where: { shopId: shop.id, status: 'COMPLETED' }, _sum: { totalAmount: true } }),
    ]);

    reply.send({
      shop: serializeShop(shop, {
        memberCount: shop._count.memberships,
        productCount: shop._count.products,
        itemCount: shop._count.items,
        soldItemCount: soldItems,
        saleCount: shop._count.sales,
        totalRevenue: revenue._sum.totalAmount ?? 0,
      }),
    });
  });

  fastify.patch('/admin/shops/:shopId/status', {
    schema: {
      tags: ['Admin'],
      summary: 'Activate or suspend a shop (SUPERADMIN)',
      description: 'Suspending a shop blocks all of its members from shop-scoped APIs. Requires SUPERADMIN.',
      params: { type: 'object', required: ['shopId'], properties: { shopId: { type: 'string' } } },
      body: {
        type: 'object',
        required: ['status'],
        properties: { status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED'] } },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const params = shopIdParam.parse(request.params);
    const body = shopStatusSchema.parse(request.body);
    const actor = (request as any).user;

    const existing = await prisma.shop.findUnique({ where: { id: params.shopId } });
    if (!existing) {
      reply.code(404).send({ error: 'Not Found', message: 'Shop not found.' });
      return;
    }

    const shop = await prisma.$transaction(async (tx) => {
      const updated = await tx.shop.update({
        where: { id: params.shopId },
        data: { status: body.status },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorEmail: actor?.email ?? null,
          action: 'shop.status.update',
          resource: `shop:${params.shopId}`,
          metadata: { from: existing.status, to: body.status } as any,
        },
      });

      return updated;
    });

    reply.send({ shop: serializeShop(shop) });
  });

  fastify.get('/admin/users', {
    schema: {
      tags: ['Admin'],
      summary: 'List platform users (SUPERADMIN)',
      description: 'Paginated list of all users across all shops. Never returns password hashes or tokens. Requires SUPERADMIN.',
      querystring: {
        type: 'object',
        properties: {
          page: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          q: { type: 'string' },
          role: { type: 'string', enum: ['OWNER', 'SELLER', 'SUPERADMIN'] },
          status: { type: 'string', enum: ['all', 'active', 'suspended', 'archived'], default: 'all' },
          verified: { type: 'string', enum: ['verified', 'unverified'] },
        },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const query = usersQuery.parse(request.query);

    const where: any = {};
    // Archived accounts are excluded from normal listings unless explicitly
    // requested via status=archived.
    if (query.status === 'archived') {
      where.archivedAt = { not: null };
    } else {
      where.archivedAt = null;
      if (query.status === 'active') where.active = true;
      if (query.status === 'suspended') where.active = false;
    }
    if (query.verified === 'verified') {
      where.AND = where.AND ?? [];
      where.AND.push(verifiedWhere);
    } else if (query.verified === 'unverified') {
      where.NOT = verifiedWhere;
    }
    if (query.q) {
      where.AND = where.AND ?? [];
      where.AND.push({
        OR: [
          { name: { contains: query.q, mode: 'insensitive' } },
          { email: { contains: query.q, mode: 'insensitive' } },
          { phone: { contains: query.q, mode: 'insensitive' } },
        ],
      });
    }
    if (query.role === 'SUPERADMIN') {
      where.platformRole = 'SUPERADMIN';
    } else if (query.role) {
      where.memberships = { some: { role: query.role, active: true } };
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        include: {
          memberships: {
            where: { active: true },
            include: {
              shop: { select: { id: true, name: true, status: true } },
              createdBy: { select: { platformRole: true } },
            },
          },
          _count: { select: { memberships: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.user.count({ where }),
    ]);

    reply.send({
      users: users.map(serializeUser),
      total,
      page: query.page,
      pageSize: query.pageSize,
    });
  });

  fastify.get('/admin/users/:userId', {
    schema: {
      tags: ['Admin'],
      summary: 'View user detail (SUPERADMIN)',
      description: 'Returns full account info, every shop membership (including inactive), and recent audit activity involving the user. Requires SUPERADMIN.',
      params: { type: 'object', required: ['userId'], properties: { userId: { type: 'string' } } },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const params = userIdParam.parse(request.params);

    const user = await prisma.user.findUnique({
      where: { id: params.userId },
      include: {
        // ALL memberships — active and inactive — so the admin sees the
        // complete picture. Never includes passwordHash or tokens.
        memberships: {
          include: {
            shop: { select: { id: true, name: true, status: true, currency: true } },
            createdBy: { select: { id: true, name: true, email: true, platformRole: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
        _count: { select: { memberships: true } },
      },
    });
    if (!user) {
      reply.code(404).send({ error: 'Not Found', message: 'User not found.' });
      return;
    }

    // Activity = audit entries the user performed OR that targeted them as a
    // member (memberUserId lives in the JSON metadata).
    const activity = await prisma.auditLog.findMany({
      where: {
        OR: [
          { actorUserId: user.id },
          { metadata: { path: ['memberUserId'], equals: user.id } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });

    reply.send({
      user: serializeUser(user),
      memberships: user.memberships.map((m: any) => ({
        membershipId: m.id,
        shopId: m.shopId,
        role: m.role,
        active: m.active,
        createdAt: m.createdAt,
        shop: m.shop,
        addedBy: m.createdBy ?? null,
      })),
      activity,
    });
  });

  // Guards against deactivating/archiving the final active SUPERADMIN,
  // which would lock everyone out of platform administration.
  const assertNotLastSuperAdmin = async (tx: any, user: any, action: string) => {
    if (user.platformRole !== 'SUPERADMIN' || !user.active || user.archivedAt) return;
    const others = await tx.user.count({
      where: {
        platformRole: 'SUPERADMIN',
        active: true,
        archivedAt: null,
        id: { not: user.id },
      },
    });
    if (others === 0) {
      const err: any = new Error(`Cannot ${action} the last active Super Admin account.`);
      err.statusCode = 400;
      throw err;
    }
  };

  fastify.patch('/admin/users/:userId/status', {
    schema: {
      tags: ['Admin'],
      summary: 'Activate or deactivate a user (SUPERADMIN)',
      description: 'Deactivating a user blocks their login and all protected API access. Requires SUPERADMIN.',
      params: { type: 'object', required: ['userId'], properties: { userId: { type: 'string' } } },
      body: {
        type: 'object',
        required: ['active'],
        properties: { active: { type: 'boolean' } },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const params = userIdParam.parse(request.params);
    const body = userStatusSchema.parse(request.body);
    const actor = (request as any).user;

    if (params.userId === actor.id && !body.active) {
      reply.code(400).send({ error: 'Bad Request', message: 'You cannot deactivate your own account.' });
      return;
    }

    const existing = await prisma.user.findUnique({ where: { id: params.userId } });
    if (!existing) {
      reply.code(404).send({ error: 'Not Found', message: 'User not found.' });
      return;
    }

    const user = await prisma.$transaction(async (tx) => {
      if (!body.active) {
        await assertNotLastSuperAdmin(tx, existing, 'deactivate');
      }
      const updated = await tx.user.update({
        where: { id: params.userId },
        data: { active: body.active },
        include: {
          memberships: {
            where: { active: true },
            include: {
              shop: { select: { id: true, name: true, status: true } },
              createdBy: { select: { platformRole: true } },
            },
          },
        },
      });

      // Deactivation must kill the refresh-token chain immediately, not just
      // the current 15-minute access token.
      if (!body.active) {
        await tx.refreshToken.updateMany({
          where: { userId: updated.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorEmail: actor?.email ?? null,
          action: 'user.status.update',
          resource: `user:${updated.id}`,
          metadata: { from: existing.active, to: body.active, targetEmail: updated.email } as any,
        },
      });

      return updated;
    });

    reply.send({ user: serializeUser(user) });
  });

  const archiveSchema = z.object({ archived: z.boolean() });

  fastify.patch('/admin/users/:userId/archive', {
    schema: {
      tags: ['Admin'],
      summary: 'Archive or restore a user account (SUPERADMIN)',
      description: 'Archiving blocks all access like suspension but is a distinct, restorable state. Memberships and history are preserved. Requires SUPERADMIN.',
      params: { type: 'object', required: ['userId'], properties: { userId: { type: 'string' } } },
      body: {
        type: 'object',
        required: ['archived'],
        properties: { archived: { type: 'boolean' } },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const params = userIdParam.parse(request.params);
    const body = archiveSchema.parse(request.body);
    const actor = (request as any).user;

    if (params.userId === actor.id && body.archived) {
      reply.code(400).send({ error: 'Bad Request', message: 'You cannot archive your own account.' });
      return;
    }

    const existing = await prisma.user.findUnique({ where: { id: params.userId } });
    if (!existing) {
      reply.code(404).send({ error: 'Not Found', message: 'User not found.' });
      return;
    }

    try {
      const user = await prisma.$transaction(async (tx) => {
        if (body.archived) {
          await assertNotLastSuperAdmin(tx, existing, 'archive');
        }
        const updated = await tx.user.update({
          where: { id: params.userId },
          data: { archivedAt: body.archived ? new Date() : null },
          include: {
            memberships: {
              where: { active: true },
              include: {
                shop: { select: { id: true, name: true, status: true } },
                createdBy: { select: { platformRole: true } },
              },
            },
            _count: { select: { memberships: true } },
          },
        });

        // Archiving kills the refresh-token chain immediately, same as
        // deactivation.
        if (body.archived) {
          await tx.refreshToken.updateMany({
            where: { userId: updated.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }

        await tx.auditLog.create({
          data: {
            actorUserId: actor?.id ?? null,
            actorEmail: actor?.email ?? null,
            action: body.archived ? 'user.archive' : 'user.restore',
            resource: `user:${updated.id}`,
            metadata: {
              fromArchived: existing.archivedAt !== null,
              toArchived: body.archived,
              targetEmail: updated.email,
            } as any,
          },
        });

        return updated;
      });

      reply.send({ user: serializeUser(user) });
    } catch (error) {
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode === 400) {
        reply.code(400).send({ error: 'Bad Request', message: (error as Error).message });
        return;
      }
      throw error;
    }
  });

  fastify.get('/admin/stats', {
    schema: {
      tags: ['Admin'],
      summary: 'Platform-wide statistics (SUPERADMIN)',
      description: 'Aggregate counts and revenue across all shops. Requires SUPERADMIN.',
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    // Membership stats count only active memberships — deactivated members
    // are not part of the platform's active workforce.
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [shops, users, memberships, items, sales, revenue, expenses, returnRecords, shopsByStatus, usersByStatus, newShops30d, newUsers30d] = await Promise.all([
      prisma.shop.count(),
      prisma.user.count(),
      prisma.userShopAccess.groupBy({ by: ['role'], where: { active: true }, _count: { _all: true } }),
      prisma.item.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.sale.count({ where: { status: 'COMPLETED' } }),
      prisma.sale.aggregate({ where: { status: 'COMPLETED' }, _sum: { totalAmount: true, profit: true } }),
      prisma.expense.aggregate({ _sum: { amount: true } }),
      prisma.returnRecord.findMany({
        where: { status: 'RETURNED' },
        include: { sale: { include: { saleItems: true } } },
      }),
      prisma.shop.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.user.groupBy({ by: ['active', 'archivedAt'], _count: { _all: true } }),
      prisma.shop.count({ where: { createdAt: { gte: thirtyDaysAgo } } }),
      prisma.user.count({ where: { createdAt: { gte: thirtyDaysAgo } } }),
    ]);

    // Returns are netted via the recorded ReturnRecord.saleId -> Sale ->
    // SaleItem relationship, so a resold item's later return cycle is counted
    // independently and never double-subtracts. The sale-level discount is
    // allocated proportionally across the original sale's lines.
    const returnAdj = computeReturnAdjustments(returnRecords);

    const grossRevenue = Number(revenue._sum.totalAmount ?? 0);
    const grossProfit = Number(revenue._sum.profit ?? 0);
    const roleCounts = Object.fromEntries(memberships.map((m: any) => [m.role, m._count._all]));
    const itemCounts = Object.fromEntries(items.map((i: any) => [i.status, i._count._all]));

    reply.send({
      shops,
      users,
      memberships: roleCounts,
      items: itemCounts,
      completedSales: sales,
      totalRevenue: grossRevenue - returnAdj.revenue,
      totalProfit: grossProfit - returnAdj.profit,
      grossRevenue,
      grossProfit,
      returnedCount: returnAdj.matched,
      unmatchedReturns: returnAdj.unmatched,
      returnedRevenue: returnAdj.revenue,
      returnedProfit: returnAdj.profit,
      totalExpenses: expenses._sum.amount ?? 0,
      shopsByStatus: Object.fromEntries(shopsByStatus.map((s: any) => [s.status, s._count._all])),
      usersByStatus: {
        active: usersByStatus.filter((u: any) => u.active && !u.archivedAt).reduce((sum: number, u: any) => sum + u._count._all, 0),
        suspended: usersByStatus.filter((u: any) => !u.active && !u.archivedAt).reduce((sum: number, u: any) => sum + u._count._all, 0),
        archived: usersByStatus.filter((u: any) => u.archivedAt !== null).reduce((sum: number, u: any) => sum + u._count._all, 0),
      },
      newShops30d,
      newUsers30d,
    });
  });

  fastify.get('/admin/audit-logs', {
    schema: {
      tags: ['Admin'],
      summary: 'List audit logs (SUPERADMIN)',
      description: 'Paginated record of sensitive administrative actions. Requires SUPERADMIN.',
      querystring: {
        type: 'object',
        properties: {
          page: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          action: { type: 'string' },
          q: { type: 'string' },
        },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const query = auditQuery.parse(request.query);
    const where: any = {};
    const and: any[] = [];
    if (query.action) and.push({ action: { contains: query.action } });
    if (query.q) {
      and.push({
        OR: [
          { actorEmail: { contains: query.q, mode: 'insensitive' } },
          { action: { contains: query.q, mode: 'insensitive' } },
          { resource: { contains: query.q, mode: 'insensitive' } },
        ],
      });
    }
    if (and.length > 0) where.AND = and;

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.auditLog.count({ where }),
    ]);

    reply.send({ logs, total, page: query.page, pageSize: query.pageSize });
  });

  const serializeMember = (membership: any) => ({
    membershipId: membership.id,
    userId: membership.user.id,
    name: membership.user.name,
    email: membership.user.email,
    phone: membership.user.phone ?? null,
    userActive: membership.user.active,
    mustChangePassword: Boolean(membership.user.mustChangePassword),
    platformRole: membership.user.platformRole ?? null,
    role: membership.role,
    membershipActive: membership.active,
    createdAt: membership.createdAt,
    addedBy: membership.createdBy
      ? {
          id: membership.createdBy.id,
          name: membership.createdBy.name,
          email: membership.createdBy.email,
          platformRole: membership.createdBy.platformRole ?? null,
        }
      : null,
  });

  const memberInclude = {
    user: {
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        active: true,
        mustChangePassword: true,
        platformRole: true,
      },
    },
    createdBy: { select: { id: true, name: true, email: true, platformRole: true } },
  } as const;

  // Guards against leaving an ACTIVE shop without an active OWNER through
  // role changes, deactivation, or removal.
  const assertNotLastActiveOwner = async (tx: any, shopId: string, membership: any, nextRole?: string, nextActive?: boolean) => {
    const removesOwnership =
      (nextRole !== undefined && nextRole !== 'OWNER') ||
      (nextActive !== undefined && !nextActive) ||
      nextRole === undefined && nextActive === undefined;
    if (!removesOwnership) return;
    if (!(membership.role === 'OWNER' && membership.active)) return;

    const shop = await tx.shop.findUnique({ where: { id: shopId }, select: { status: true } });
    if (shop?.status !== 'ACTIVE') return;

    const otherOwners = await tx.userShopAccess.count({
      where: { shopId, role: 'OWNER', active: true, id: { not: membership.id } },
    });
    if (otherOwners === 0) {
      const err: any = new Error('This shop must keep at least one active owner.');
      err.statusCode = 400;
      throw err;
    }
  };

  fastify.get('/admin/shops/:shopId/members', {
    schema: {
      tags: ['Admin'],
      summary: 'List shop members (SUPERADMIN)',
      description: 'Returns all memberships for a shop including user status, role, and who created each membership. Requires SUPERADMIN.',
      params: { type: 'object', required: ['shopId'], properties: { shopId: { type: 'string' } } },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const params = shopIdParam.parse(request.params);
    const shop = await prisma.shop.findUnique({ where: { id: params.shopId }, select: { id: true, name: true, status: true } });
    if (!shop) {
      reply.code(404).send({ error: 'Not Found', message: 'Shop not found.' });
      return;
    }

    const memberships = await prisma.userShopAccess.findMany({
      where: { shopId: params.shopId },
      include: memberInclude,
      orderBy: { createdAt: 'asc' },
    });

    reply.send({ shop, members: memberships.map(serializeMember) });
  });

  fastify.post('/admin/shops/:shopId/members', {
    schema: {
      tags: ['Admin'],
      summary: 'Add a member to a shop (SUPERADMIN)',
      description: 'Creates an OWNER or SELLER membership for an existing user. Duplicate memberships are rejected. Requires SUPERADMIN.',
      params: { type: 'object', required: ['shopId'], properties: { shopId: { type: 'string' } } },
      body: {
        type: 'object',
        required: ['userId', 'role'],
        properties: { userId: { type: 'string' }, role: { type: 'string', enum: ['OWNER', 'SELLER'] } },
      },
      response: { 201: { type: 'object', additionalProperties: true }, ...errorResponses, 409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } } },
    },
  }, async (request, reply) => {
    const params = shopIdParam.parse(request.params);
    const body = addMemberSchema.parse(request.body);
    const actor = (request as any).user;

    const shop = await prisma.shop.findUnique({ where: { id: params.shopId } });
    if (!shop) {
      reply.code(404).send({ error: 'Not Found', message: 'Shop not found.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: body.userId } });
    if (!user) {
      reply.code(404).send({ error: 'Not Found', message: 'User not found.' });
      return;
    }
    if (user.platformRole === 'SUPERADMIN') {
      reply.code(403).send({ error: 'Forbidden', message: 'Superadmin accounts cannot be added as shop members.' });
      return;
    }

    const existing = await prisma.userShopAccess.findUnique({
      where: { userId_shopId: { userId: user.id, shopId: params.shopId } },
    });
    if (existing) {
      reply.code(409).send({ error: 'Conflict', message: `${user.name} already has a membership in this shop.` });
      return;
    }

    const member = await prisma.$transaction(async (tx) => {
      const created = await tx.userShopAccess.create({
        data: { userId: user.id, shopId: params.shopId, role: body.role, createdByUserId: actor?.id ?? null },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorEmail: actor?.email ?? null,
          action: 'member.added',
          resource: `shop:${params.shopId}`,
          metadata: {
            shopId: params.shopId,
            shopName: shop.name,
            memberUserId: user.id,
            memberName: user.name,
            memberEmail: user.email,
            actorName: actor?.name ?? null,
            toRole: body.role,
          } as any,
        },
      });
      return created;
    });

    const full = await prisma.userShopAccess.findUnique({ where: { id: member.id }, include: memberInclude });
    reply.code(201).send({ member: serializeMember(full) });
  });

  // Register a brand-new platform user and add them to the shop in one
  // transaction. SUPERADMIN may assign OWNER or SELLER; the initial password
  // is temporary (mustChangePassword forces a change on first login).
  fastify.post('/admin/shops/:shopId/members/register', {
    schema: {
      tags: ['Admin'],
      summary: 'Register a new member account (SUPERADMIN)',
      description: 'Creates a new user account with a one-time password and an OWNER or SELLER membership in the given shop. Rolls back if membership creation fails. Requires SUPERADMIN.',
      params: { type: 'object', required: ['shopId'], properties: { shopId: { type: 'string' } } },
      body: {
        type: 'object',
        required: ['name', 'email', 'password', 'role'],
        properties: {
          name: { type: 'string', minLength: 2 },
          email: { type: 'string', format: 'email' },
          phone: { type: 'string' },
          password: { type: 'string', minLength: 8 },
          role: { type: 'string', enum: ['OWNER', 'SELLER'] },
        },
      },
      response: { 201: { type: 'object', additionalProperties: true }, ...errorResponses, 409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } } },
    },
  }, async (request, reply) => {
    const params = shopIdParam.parse(request.params);
    const body = registerMemberSchema.parse(request.body);
    const actor = (request as any).user;
    const email = body.email.toLowerCase();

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

    const passwordHash = await argon2.hash(body.password);

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { name: body.name, email, phone: normalizePhone(body.phone), passwordHash, mustChangePassword: true },
      });
      const membership = await tx.userShopAccess.create({
        data: { userId: user.id, shopId: params.shopId, role: body.role, createdByUserId: actor?.id ?? null },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorEmail: actor?.email ?? null,
          action: 'member.registered',
          resource: `shop:${params.shopId}`,
          metadata: {
            shopId: params.shopId,
            shopName: shop.name,
            memberUserId: user.id,
            memberName: user.name,
            memberEmail: user.email,
            actorName: actor?.name ?? null,
            toRole: body.role,
            source: 'SUPERADMIN',
          } as any,
        },
      });
      return { user, membership };
    });

    const full = await prisma.userShopAccess.findUnique({ where: { id: result.membership.id }, include: memberInclude });
    reply.code(201).send({ member: serializeMember(full) });
  });

  fastify.patch('/admin/shops/:shopId/members/:membershipId', {
    schema: {
      tags: ['Admin'],
      summary: 'Update a shop membership (SUPERADMIN)',
      description: 'Changes a member\'s role and/or membership status. Cannot leave an active shop without an active owner. Requires SUPERADMIN.',
      params: { type: 'object', required: ['shopId', 'membershipId'], properties: { shopId: { type: 'string' }, membershipId: { type: 'string' } } },
      body: {
        type: 'object',
        properties: { role: { type: 'string', enum: ['OWNER', 'SELLER'] }, active: { type: 'boolean' } },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const params = membershipParams.parse(request.params);
    const body = updateMemberSchema.parse(request.body);
    const actor = (request as any).user;

    const membership = await prisma.userShopAccess.findFirst({
      where: { id: params.membershipId, shopId: params.shopId },
      include: { user: { select: { id: true, name: true, email: true } }, shop: { select: { id: true, name: true } } },
    });
    if (!membership) {
      reply.code(404).send({ error: 'Not Found', message: 'Membership not found in this shop.' });
      return;
    }
    if (body.role === undefined && body.active === undefined) {
      reply.code(400).send({ error: 'Bad Request', message: 'Provide a role or active status to update.' });
      return;
    }

    // Snapshot before the transaction — the membership object must not be
    // read after the update for audit "from" values.
    const prevRole = membership.role;
    const prevActive = membership.active;

    try {
      const updated = await prisma.$transaction(async (tx) => {
        await assertNotLastActiveOwner(tx, params.shopId, membership, body.role, body.active);

        const next = await tx.userShopAccess.update({
          where: { id: membership.id },
          data: {
            ...(body.role !== undefined ? { role: body.role } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
          },
        });

        if (body.role !== undefined && body.role !== prevRole) {
          await tx.auditLog.create({
            data: {
              actorUserId: actor?.id ?? null,
              actorEmail: actor?.email ?? null,
              action: 'member.role.update',
              resource: `shop:${params.shopId}`,
              metadata: {
                shopId: params.shopId,
                shopName: membership.shop?.name ?? null,
                memberUserId: membership.user.id,
                memberName: membership.user.name,
                memberEmail: membership.user.email,
                actorName: actor?.name ?? null,
                fromRole: prevRole,
                toRole: body.role,
              } as any,
            },
          });
        }
        if (body.active !== undefined && body.active !== prevActive) {
          await tx.auditLog.create({
            data: {
              actorUserId: actor?.id ?? null,
              actorEmail: actor?.email ?? null,
              action: 'member.status.update',
              resource: `shop:${params.shopId}`,
              metadata: {
                shopId: params.shopId,
                shopName: membership.shop?.name ?? null,
                memberUserId: membership.user.id,
                memberName: membership.user.name,
                memberEmail: membership.user.email,
                actorName: actor?.name ?? null,
                fromActive: prevActive,
                toActive: body.active,
              } as any,
            },
          });
        }
        return next;
      });

      const full = await prisma.userShopAccess.findUnique({ where: { id: updated.id }, include: memberInclude });
      reply.send({ member: serializeMember(full) });
    } catch (error) {
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode === 400) {
        reply.code(400).send({ error: 'Bad Request', message: (error as Error).message });
        return;
      }
      throw error;
    }
  });

  fastify.delete('/admin/shops/:shopId/members/:membershipId', {
    schema: {
      tags: ['Admin'],
      summary: 'Remove a membership (SUPERADMIN)',
      description: 'Deletes the membership without deleting the user account or historical data. Cannot remove the last active owner of an active shop. Requires SUPERADMIN.',
      params: { type: 'object', required: ['shopId', 'membershipId'], properties: { shopId: { type: 'string' }, membershipId: { type: 'string' } } },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const params = membershipParams.parse(request.params);
    const actor = (request as any).user;

    const membership = await prisma.userShopAccess.findFirst({
      where: { id: params.membershipId, shopId: params.shopId },
      include: { user: { select: { id: true, name: true, email: true } }, shop: { select: { id: true, name: true } } },
    });
    if (!membership) {
      reply.code(404).send({ error: 'Not Found', message: 'Membership not found in this shop.' });
      return;
    }

    try {
      await prisma.$transaction(async (tx) => {
        await assertNotLastActiveOwner(tx, params.shopId, membership);
        await tx.userShopAccess.delete({ where: { id: membership.id } });
        await tx.auditLog.create({
          data: {
            actorUserId: actor?.id ?? null,
            actorEmail: actor?.email ?? null,
            action: 'member.removed',
            resource: `shop:${params.shopId}`,
            metadata: {
              shopId: params.shopId,
              shopName: membership.shop?.name ?? null,
              memberUserId: membership.user.id,
              memberName: membership.user.name,
              memberEmail: membership.user.email,
              actorName: actor?.name ?? null,
              fromRole: membership.role,
            } as any,
          },
        });
      });
      reply.send({ removed: true });
    } catch (error) {
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode === 400) {
        reply.code(400).send({ error: 'Bad Request', message: (error as Error).message });
        return;
      }
      throw error;
    }
  });

  // Paginated platform shop directory with owner info, status filtering and
  // search — powers the admin Shops screen.
  fastify.get('/admin/shops', {
    schema: {
      tags: ['Admin'],
      summary: 'List all shops (SUPERADMIN)',
      description: 'Paginated, searchable directory of every shop with owner and activity counts. Requires SUPERADMIN.',
      querystring: {
        type: 'object',
        properties: {
          page: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          q: { type: 'string' },
          status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED', 'all'], default: 'all' },
        },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const query = shopsQuery.parse(request.query);
    const where: any = {};
    if (query.status !== 'all') where.status = query.status;
    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { address: { contains: query.q, mode: 'insensitive' } },
        { phone: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    const [shops, total] = await Promise.all([
      prisma.shop.findMany({
        where,
        include: {
          _count: { select: { memberships: true, products: true, items: true, sales: true } },
          memberships: {
            where: { role: 'OWNER', active: true },
            take: 1,
            include: { user: { select: { id: true, name: true, email: true, active: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.shop.count({ where }),
    ]);

    reply.send({
      shops: shops.map((shop: any) => ({
        ...serializeShop(shop, {
          memberCount: shop._count.memberships,
          productCount: shop._count.products,
          itemCount: shop._count.items,
          saleCount: shop._count.sales,
        }),
        owner: shop.memberships[0]?.user
          ? {
              id: shop.memberships[0].user.id,
              name: shop.memberships[0].user.name,
              email: shop.memberships[0].user.email,
              active: shop.memberships[0].user.active,
            }
          : null,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    });
  });

  // Platform-level reporting: daily growth and revenue buckets over a date
  // range, plus top shops by revenue. All figures come from real Shop, User
  // and Sale rows — there is no subscription/billing data in the schema.
  fastify.get('/admin/reports', {
    schema: {
      tags: ['Admin'],
      summary: 'Platform growth and revenue report (SUPERADMIN)',
      description: 'Daily buckets for new shops, new users, sales and revenue between from/to (defaults to the last 30 days). Requires SUPERADMIN.',
      querystring: {
        type: 'object',
        properties: {
          from: { type: 'string' },
          to: { type: 'string' },
        },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const query = reportsQuery.parse(request.query);
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
      reply.code(400).send({ error: 'Bad Request', message: 'Provide a valid from/to date range.' });
      return;
    }

    const [newShops, newUsers, rangeSales, shopSales] = await Promise.all([
      prisma.shop.findMany({ where: { createdAt: { gte: from, lt: to } }, select: { createdAt: true } }),
      prisma.user.findMany({ where: { createdAt: { gte: from, lt: to } }, select: { createdAt: true } }),
      prisma.sale.findMany({
        where: { status: 'COMPLETED', createdAt: { gte: from, lt: to } },
        select: { createdAt: true, totalAmount: true, profit: true },
      }),
      prisma.sale.groupBy({
        by: ['shopId'],
        where: { status: 'COMPLETED', createdAt: { gte: from, lt: to } },
        _sum: { totalAmount: true },
        _count: { _all: true },
        orderBy: { _sum: { totalAmount: 'desc' } },
        take: 5,
      }),
    ]);

    const dayKey = (d: Date) => d.toISOString().slice(0, 10);
    const buckets = new Map<string, { date: string; newShops: number; newUsers: number; sales: number; revenue: number; profit: number }>();
    // Iterate UTC calendar days so every timestamp in [from, to) lands in a bucket.
    const startDay = new Date(`${dayKey(from)}T00:00:00.000Z`).getTime();
    const endDay = new Date(`${dayKey(to)}T00:00:00.000Z`).getTime();
    for (let t = startDay; t <= endDay; t += 24 * 60 * 60 * 1000) {
      const key = dayKey(new Date(t));
      buckets.set(key, { date: key, newShops: 0, newUsers: 0, sales: 0, revenue: 0, profit: 0 });
    }
    const bucket = (d: Date) => {
      const b = buckets.get(dayKey(d));
      return b;
    };

    for (const s of newShops) { const b = bucket(s.createdAt); if (b) b.newShops += 1; }
    for (const u of newUsers) { const b = bucket(u.createdAt); if (b) b.newUsers += 1; }
    for (const sale of rangeSales) {
      const b = bucket(sale.createdAt);
      if (!b) continue;
      b.sales += 1;
      b.revenue += Number(sale.totalAmount ?? 0);
      b.profit += Number(sale.profit ?? 0);
    }

    const topShopIds = shopSales.map((s: any) => s.shopId);
    const topShops = topShopIds.length
      ? await prisma.shop.findMany({ where: { id: { in: topShopIds } }, select: { id: true, name: true } })
      : [];
    const shopNameById = new Map(topShops.map((s: any) => [s.id, s.name]));

    const daily = [...buckets.values()];
    reply.send({
      from: from.toISOString(),
      to: to.toISOString(),
      daily,
      totals: daily.reduce(
        (acc, d) => ({
          newShops: acc.newShops + d.newShops,
          newUsers: acc.newUsers + d.newUsers,
          sales: acc.sales + d.sales,
          revenue: acc.revenue + d.revenue,
          profit: acc.profit + d.profit,
        }),
        { newShops: 0, newUsers: 0, sales: 0, revenue: 0, profit: 0 },
      ),
      topShops: shopSales.map((s: any) => ({
        shopId: s.shopId,
        name: shopNameById.get(s.shopId) ?? 'Unknown shop',
        revenue: Number(s._sum.totalAmount ?? 0),
        sales: s._count._all,
      })),
    });
  });

  // Completed shop sales across the platform — the only real transaction
  // records that exist (there is no platform billing/payment integration).
  fastify.get('/admin/transactions', {
    schema: {
      tags: ['Admin'],
      summary: 'Platform sales transactions (SUPERADMIN)',
      description: 'Paginated list of completed shop sales with shop, seller, amount, payment method and status. Requires SUPERADMIN.',
      querystring: {
        type: 'object',
        properties: {
          page: { type: 'integer', minimum: 1, default: 1 },
          pageSize: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          q: { type: 'string' },
          status: { type: 'string', enum: ['COMPLETED', 'PENDING', 'FAILED', 'all'], default: 'all' },
        },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const query = transactionsQuery.parse(request.query);
    const where: any = {};
    if (query.status !== 'all') where.status = query.status;
    if (query.q) {
      where.OR = [
        { saleNumber: { contains: query.q, mode: 'insensitive' } },
        { shop: { name: { contains: query.q, mode: 'insensitive' } } },
        { seller: { name: { contains: query.q, mode: 'insensitive' } } },
        { seller: { email: { contains: query.q, mode: 'insensitive' } } },
      ];
    }

    const [sales, total] = await Promise.all([
      prisma.sale.findMany({
        where,
        include: {
          shop: { select: { id: true, name: true, status: true } },
          seller: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.sale.count({ where }),
    ]);

    reply.send({
      transactions: sales.map((sale: any) => ({
        id: sale.id,
        saleNumber: sale.saleNumber,
        status: sale.status,
        paymentMethod: sale.paymentMethod,
        totalAmount: sale.totalAmount,
        profit: sale.profit,
        createdAt: sale.createdAt,
        shop: sale.shop,
        seller: sale.seller,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    });
  });

  // Unified admin feed: published announcements plus recent sensitive audit
  // events. Everything returned is real persisted data.
  fastify.get('/admin/notifications', {
    schema: {
      tags: ['Admin'],
      summary: 'Admin notification feed (SUPERADMIN)',
      description: 'Recent published announcements and sensitive platform audit events. Requires SUPERADMIN.',
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const [announcements, auditEvents] = await Promise.all([
      prisma.announcement.findMany({
        where: { published: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.auditLog.findMany({
        where: {
          OR: [
            { action: { startsWith: 'shop.status' } },
            { action: { startsWith: 'user.status' } },
            { action: { startsWith: 'user.archive' } },
            { action: { startsWith: 'user.restore' } },
            { action: { startsWith: 'announcement' } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    const notifications = [
      ...announcements.map((a: any) => ({
        id: `announcement:${a.id}`,
        kind: 'announcement' as const,
        severity: a.severity,
        title: a.title,
        body: a.body,
        createdAt: a.createdAt,
      })),
      ...auditEvents.map((log: any) => ({
        id: `audit:${log.id}`,
        kind: 'audit' as const,
        severity: 'INFO',
        title: log.action,
        body: [log.actorEmail, log.resource].filter(Boolean).join(' • ') || null,
        createdAt: log.createdAt,
      })),
    ]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 30);

    reply.send({ notifications });
  });

  const serializeAnnouncement = (a: any) => ({
    id: a.id,
    title: a.title,
    body: a.body,
    severity: a.severity,
    published: a.published,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    createdBy: a.createdBy
      ? { id: a.createdBy.id, name: a.createdBy.name, email: a.createdBy.email }
      : null,
  });

  const announcementInclude = {
    createdBy: { select: { id: true, name: true, email: true } },
  } as const;

  fastify.get('/admin/announcements', {
    schema: {
      tags: ['Admin'],
      summary: 'List announcements (SUPERADMIN)',
      description: 'All platform announcements, published and draft. Requires SUPERADMIN.',
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (_request, reply) => {
    const announcements = await prisma.announcement.findMany({
      include: announcementInclude,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    reply.send({ announcements: announcements.map(serializeAnnouncement) });
  });

  fastify.post('/admin/announcements', {
    schema: {
      tags: ['Admin'],
      summary: 'Create an announcement (SUPERADMIN)',
      description: 'Creates a platform announcement. Published announcements appear in the admin notification feed. Requires SUPERADMIN.',
      body: {
        type: 'object',
        required: ['title', 'body'],
        properties: {
          title: { type: 'string', minLength: 3, maxLength: 200 },
          body: { type: 'string', minLength: 1, maxLength: 5000 },
          severity: { type: 'string', enum: ['INFO', 'WARNING', 'CRITICAL'] },
          published: { type: 'boolean' },
        },
      },
      response: { 201: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const body = announcementSchema.parse(request.body);
    const actor = (request as any).user;

    const announcement = await prisma.$transaction(async (tx) => {
      const created = await tx.announcement.create({
        data: { ...body, createdByUserId: actor?.id ?? null },
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorEmail: actor?.email ?? null,
          action: body.published ? 'announcement.publish' : 'announcement.create',
          resource: `announcement:${created.id}`,
          metadata: { title: created.title, severity: created.severity } as any,
        },
      });
      return created;
    });

    const full = await prisma.announcement.findUnique({ where: { id: announcement.id }, include: announcementInclude });
    reply.code(201).send({ announcement: serializeAnnouncement(full) });
  });

  fastify.patch('/admin/announcements/:announcementId', {
    schema: {
      tags: ['Admin'],
      summary: 'Update an announcement (SUPERADMIN)',
      description: 'Updates title, body, severity or published state. Requires SUPERADMIN.',
      params: { type: 'object', required: ['announcementId'], properties: { announcementId: { type: 'string' } } },
      body: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 3, maxLength: 200 },
          body: { type: 'string', minLength: 1, maxLength: 5000 },
          severity: { type: 'string', enum: ['INFO', 'WARNING', 'CRITICAL'] },
          published: { type: 'boolean' },
        },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const { announcementId } = request.params as { announcementId: string };
    const body = announcementUpdateSchema.parse(request.body);
    const actor = (request as any).user;

    const existing = await prisma.announcement.findUnique({ where: { id: announcementId } });
    if (!existing) {
      reply.code(404).send({ error: 'Not Found', message: 'Announcement not found.' });
      return;
    }

    const announcement = await prisma.$transaction(async (tx) => {
      const updated = await tx.announcement.update({ where: { id: announcementId }, data: body });
      if (body.published !== undefined && body.published !== existing.published) {
        await tx.auditLog.create({
          data: {
            actorUserId: actor?.id ?? null,
            actorEmail: actor?.email ?? null,
            action: body.published ? 'announcement.publish' : 'announcement.unpublish',
            resource: `announcement:${announcementId}`,
            metadata: { title: updated.title } as any,
          },
        });
      } else {
        await tx.auditLog.create({
          data: {
            actorUserId: actor?.id ?? null,
            actorEmail: actor?.email ?? null,
            action: 'announcement.update',
            resource: `announcement:${announcementId}`,
            metadata: { title: updated.title } as any,
          },
        });
      }
      return updated;
    });

    const full = await prisma.announcement.findUnique({ where: { id: announcement.id }, include: announcementInclude });
    reply.send({ announcement: serializeAnnouncement(full) });
  });

  fastify.delete('/admin/announcements/:announcementId', {
    schema: {
      tags: ['Admin'],
      summary: 'Delete an announcement (SUPERADMIN)',
      description: 'Permanently deletes an announcement. Requires SUPERADMIN.',
      params: { type: 'object', required: ['announcementId'], properties: { announcementId: { type: 'string' } } },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const { announcementId } = request.params as { announcementId: string };
    const actor = (request as any).user;

    const existing = await prisma.announcement.findUnique({ where: { id: announcementId } });
    if (!existing) {
      reply.code(404).send({ error: 'Not Found', message: 'Announcement not found.' });
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.announcement.delete({ where: { id: announcementId } });
      await tx.auditLog.create({
        data: {
          actorUserId: actor?.id ?? null,
          actorEmail: actor?.email ?? null,
          action: 'announcement.delete',
          resource: `announcement:${announcementId}`,
          metadata: { title: existing.title } as any,
        },
      });
    });

    reply.send({ deleted: true });
  });
};

export default adminRoutes;
