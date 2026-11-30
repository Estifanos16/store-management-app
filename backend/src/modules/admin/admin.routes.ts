import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';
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

const usersQuery = paginationQuery.extend({
  role: z.enum(['OWNER', 'SELLER', 'SUPERADMIN']).optional(),
});

const auditQuery = paginationQuery.extend({
  action: z.string().optional(),
});

const errorResponses = {
  400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
  404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } } },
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

const serializeUser = (user: any) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  active: user.active,
  mustChangePassword: Boolean(user.mustChangePassword),
  platformRole: user.platformRole ?? null,
  memberships: (user.memberships ?? []).map((membership: any) => ({
    shopId: membership.shopId,
    role: membership.role,
    active: membership.active,
    shop: membership.shop
      ? { id: membership.shop.id, name: membership.shop.name, status: membership.shop.status }
      : undefined,
  })),
  createdAt: user.createdAt,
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
        },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const query = usersQuery.parse(request.query);

    const where: any = {};
    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { email: { contains: query.q, mode: 'insensitive' } },
      ];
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
            include: { shop: { select: { id: true, name: true, status: true } } },
          },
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
      const updated = await tx.user.update({
        where: { id: params.userId },
        data: { active: body.active },
        include: {
          memberships: {
            where: { active: true },
            include: { shop: { select: { id: true, name: true, status: true } } },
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
    const [shops, users, memberships, items, sales, revenue, expenses, returnRecords] = await Promise.all([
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
        },
      },
      response: { 200: { type: 'object', additionalProperties: true }, ...errorResponses },
    },
  }, async (request, reply) => {
    const query = auditQuery.parse(request.query);
    const where = query.action ? { action: { contains: query.action } } : {};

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
};

export default adminRoutes;
