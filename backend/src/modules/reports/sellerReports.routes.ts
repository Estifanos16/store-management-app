import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';
import { buildSellerMetrics, bucketSalesActivity, ActivityGranularity } from '../../lib/sellerPerformance.js';

const shopQuery = z.object({
  shopId: z.string().min(1),
  from: z.string().optional(),
  to: z.string().optional(),
});

const sellerParams = z.object({
  sellerId: z.string().min(1),
});

const sellerDetailQuery = shopQuery.extend({
  granularity: z.enum(['day', 'week', 'month']).optional(),
});

// Parses optional ISO date bounds. Returns undefined for "all time" and
// throws a 400-tagged error on unparseable input.
const parseDateRange = (from?: string, to?: string) => {
  const gte = from ? new Date(from) : undefined;
  const lte = to ? new Date(to) : undefined;
  if ((from && Number.isNaN(gte!.getTime())) || (to && Number.isNaN(lte!.getTime()))) {
    const error = new Error('Invalid date filter. Use ISO 8601 dates.');
    (error as any).statusCode = 400;
    throw error;
  }
  const createdAt: any = {};
  if (gte) createdAt.gte = gte;
  if (lte) createdAt.lte = lte;
  return Object.keys(createdAt).length ? createdAt : undefined;
};

const saleInclude = {
  saleItems: {
    include: { product: { select: { id: true, name: true } } },
  },
} as const;

// Returns are filtered by their ORIGINAL sale's createdAt — the same
// sold_at convention as the rest of reporting — so a return reduces the
// period in which the sale happened and is attributed to that sale's
// seller, not to whoever processed the return.
const returnInclude = {
  sale: {
    include: {
      saleItems: {
        include: { product: { select: { id: true, name: true } } },
      },
    },
  },
} as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

const serializeOverviewSeller = (sellerId: string, info: any, m: any) => ({
  sellerId,
  name: info?.name ?? 'Unknown seller',
  email: info?.email ?? null,
  role: info?.role ?? null,
  membershipActive: info?.membershipActive ?? null,
  userActive: info?.userActive ?? null,
  itemsSold: m?.itemsSold ?? 0,
  salesCount: m?.salesCount ?? 0,
  revenue: round2(m?.netRevenue ?? 0),
  profit: round2(m?.netProfit ?? 0),
  margin: round2(m?.margin ?? 0),
  returnedItems: m?.returnedItems ?? 0,
  returnRate: round2(m?.returnRate ?? 0),
});

const sellerReportsRoutes: FastifyPluginAsync = async (fastify) => {
  // Seller overview: every SELLER member of the shop (active or deactivated
  // membership) plus anyone with sales/returns in the shop — inactive
  // sellers keep their historical performance.
  fastify.get('/reports/by-seller', {
    schema: {
      tags: ['Reports'],
      summary: 'Seller performance overview',
      description: 'Owner-only. Per-seller sales, revenue, profit, and return metrics for the selected shop and date range.',
      querystring: {
        type: 'object',
        required: ['shopId'],
        properties: {
          shopId: { type: 'string' },
          from: { type: 'string' },
          to: { type: 'string' },
        },
      },
      response: {
        200: { type: 'object', additionalProperties: true },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const query = shopQuery.parse(request.query);
    await fastify.requireShopRole(query.shopId, ['OWNER'])(request, reply);
    const createdAt = parseDateRange(query.from, query.to);

    const [sales, returnRecords, memberships] = await Promise.all([
      prisma.sale.findMany({
        where: { shopId: query.shopId, status: 'COMPLETED', ...(createdAt ? { createdAt } : {}) },
        include: saleInclude,
      }),
      prisma.returnRecord.findMany({
        where: {
          shopId: query.shopId,
          status: 'RETURNED',
          ...(createdAt ? { sale: { is: { createdAt } } } : {}),
        },
        include: returnInclude,
      }),
      prisma.userShopAccess.findMany({
        where: { shopId: query.shopId, role: 'SELLER' },
        include: { user: { select: { id: true, name: true, email: true, active: true } } },
      }),
    ]);

    const metrics = buildSellerMetrics(sales, returnRecords);

    // Seller directory: all SELLER memberships (active flag preserved) plus
    // any sellerId that appears in the metrics but has no membership row
    // (e.g. a removed member or an owner who also sold).
    const infoBySeller = new Map<string, any>();
    for (const membership of memberships) {
      infoBySeller.set(membership.user.id, {
        name: membership.user.name,
        email: membership.user.email,
        role: membership.role,
        membershipActive: membership.active,
        userActive: membership.user.active,
      });
    }
    for (const sellerId of metrics.keys()) {
      if (!infoBySeller.has(sellerId)) {
        const user = await prisma.user.findUnique({
          where: { id: sellerId },
          select: { id: true, name: true, email: true, active: true },
        });
        infoBySeller.set(sellerId, {
          name: user?.name ?? 'Unknown seller',
          email: user?.email ?? null,
          role: null,
          membershipActive: null,
          userActive: user?.active ?? null,
        });
      }
    }

    const sellers = [...infoBySeller.keys()].map((sellerId) =>
      serializeOverviewSeller(sellerId, infoBySeller.get(sellerId), metrics.get(sellerId)),
    );

    // Stable ordering: most revenue first, then name.
    sellers.sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));

    reply.send({ shopId: query.shopId, from: query.from ?? null, to: query.to ?? null, sellers });
  });

  // Individual seller detail: summary, product breakdown, activity buckets,
  // returns, and payment-method split — all for one seller, same shop and
  // date range.
  fastify.get('/reports/by-seller/:sellerId', {
    schema: {
      tags: ['Reports'],
      summary: 'Individual seller performance',
      description: 'Owner-only. Detailed performance report for one seller: summary, products, activity, returns, and payment methods.',
      params: {
        type: 'object',
        required: ['sellerId'],
        properties: { sellerId: { type: 'string' } },
      },
      querystring: {
        type: 'object',
        required: ['shopId'],
        properties: {
          shopId: { type: 'string' },
          from: { type: 'string' },
          to: { type: 'string' },
          granularity: { type: 'string', enum: ['day', 'week', 'month'] },
        },
      },
      response: {
        200: { type: 'object', additionalProperties: true },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const params = sellerParams.parse(request.params);
    const query = sellerDetailQuery.parse(request.query);
    await fastify.requireShopRole(query.shopId, ['OWNER'])(request, reply);
    const createdAt = parseDateRange(query.from, query.to);
    const granularity: ActivityGranularity = query.granularity ?? 'day';

    // The seller must have a membership in this shop or sales history in it —
    // anything else is not a valid report target.
    const [membership, historicalSales] = await Promise.all([
      prisma.userShopAccess.findUnique({
        where: { userId_shopId: { userId: params.sellerId, shopId: query.shopId } },
        include: { user: { select: { id: true, name: true, email: true, active: true } } },
      }),
      prisma.sale.count({ where: { shopId: query.shopId, sellerId: params.sellerId } }),
    ]);
    if (!membership && historicalSales === 0) {
      reply.code(404).send({ error: 'Not Found', message: 'Seller not found in this shop.' });
      return;
    }

    const saleWhere: any = { shopId: query.shopId, sellerId: params.sellerId, status: 'COMPLETED' };
    if (createdAt) saleWhere.createdAt = createdAt;

    const returnWhere: any = { shopId: query.shopId, status: 'RETURNED' };
    const saleIs: any = { sellerId: params.sellerId };
    if (createdAt) saleIs.createdAt = createdAt;
    returnWhere.sale = { is: saleIs };

    const [sales, returnRecords] = await Promise.all([
      prisma.sale.findMany({ where: saleWhere, include: saleInclude }),
      prisma.returnRecord.findMany({ where: returnWhere, include: returnInclude }),
    ]);

    const metrics = buildSellerMetrics(sales, returnRecords);
    const m = metrics.get(params.sellerId);

    const user = membership?.user ?? await prisma.user.findUnique({
      where: { id: params.sellerId },
      select: { id: true, name: true, email: true, active: true },
    });

    const products = [...(m?.products.values() ?? [])]
      .sort((a, b) => b.revenue - a.revenue);

    const topReturnedProducts = [...(m?.returnedProducts.entries() ?? [])]
      .map(([productId, r]) => ({ productId, name: r.name ?? 'Unknown product', units: r.units, refundRevenue: round2(r.refundRevenue) }))
      .sort((a, b) => b.units - a.units || b.refundRevenue - a.refundRevenue)
      .slice(0, 5);

    const payments = Object.entries(m?.payments ?? {})
      .map(([method, b]: [string, any]) => ({ method, salesCount: b.salesCount, revenue: b.revenue }))
      .sort((a, b) => b.revenue - a.revenue);

    const salesCount = m?.salesCount ?? 0;
    const netRevenue = round2(m?.netRevenue ?? 0);

    reply.send({
      shopId: query.shopId,
      seller: {
        sellerId: params.sellerId,
        name: user?.name ?? 'Unknown seller',
        email: user?.email ?? null,
        role: membership?.role ?? null,
        membershipActive: membership?.active ?? null,
        userActive: user?.active ?? null,
      },
      summary: {
        itemsSold: m?.itemsSold ?? 0,
        salesCount,
        revenue: netRevenue,
        grossRevenue: round2(m?.revenue ?? 0),
        profit: round2(m?.netProfit ?? 0),
        grossProfit: round2(m?.profit ?? 0),
        margin: round2(m?.margin ?? 0),
        avgTransactionValue: salesCount > 0 ? round2(netRevenue / salesCount) : 0,
        returnedItems: m?.returnedItems ?? 0,
        returnRate: round2(m?.returnRate ?? 0),
        discounts: round2(m?.discounts ?? 0),
        unmatchedReturns: m?.unmatchedReturns ?? 0,
      },
      products,
      activity: {
        granularity,
        buckets: bucketSalesActivity(sales, granularity),
      },
      returns: {
        returnedItems: m?.returnedItems ?? 0,
        returnRate: round2(m?.returnRate ?? 0),
        topReturnedProducts,
      },
      payments,
    });
  });
};

export default sellerReportsRoutes;
