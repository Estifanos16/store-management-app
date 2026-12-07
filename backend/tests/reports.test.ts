import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';

const state = vi.hoisted(() => ({
  saleFindManyArgs: [] as any[],
  returnFindManyArgs: [] as any[],
}));

const D = (s: string) => new Date(s);

const product = (id: string, name: string) => ({ id, name });
const line = (itemId: string, productId: string, name: string, qty: number, cost: number, price: number, discount: number, total: number) => ({
  itemId,
  productId,
  quantity: qty,
  costPrice: cost,
  sellingPrice: price,
  discount,
  totalAmount: total,
  product: product(productId, name),
});

const ownerUser = {
  id: 'user-owner',
  name: 'Shop Owner',
  email: 'owner@shop.com',
  active: true,
  phone: '0911000000',
  emailVerifiedAt: D('2026-01-01'),
  phoneVerifiedAt: D('2026-01-01'),
  mustChangePassword: false,
  platformRole: null,
  memberships: [
    { shopId: 'shop-1', role: 'OWNER', active: true, shop: { id: 'shop-1', name: 'Shop', currency: 'ETB', status: 'ACTIVE' } },
  ],
};

const sellerA: any = {
  id: 'user-seller-a',
  name: 'Seller A',
  email: 'a@shop.com',
  active: true,
  memberships: [
    { shopId: 'shop-1', role: 'SELLER', active: true, shop: { id: 'shop-1', name: 'Shop', currency: 'ETB', status: 'ACTIVE' } },
  ],
};

const sellerB: any = {
  id: 'user-seller-b',
  name: 'Seller B',
  email: 'b@shop.com',
  active: true,
  memberships: [
    // Deactivated membership — historical performance must remain visible.
    { shopId: 'shop-1', role: 'SELLER', active: false, shop: { id: 'shop-1', name: 'Shop', currency: 'ETB', status: 'ACTIVE' } },
  ],
};

const sellerOtherShop: any = {
  id: 'user-seller-x',
  name: 'Other Shop Seller',
  email: 'x@other.com',
  active: true,
  memberships: [
    { shopId: 'shop-2', role: 'SELLER', active: true, shop: { id: 'shop-2', name: 'Other', currency: 'ETB', status: 'ACTIVE' } },
  ],
};

const allUsers: Record<string, any> = {
  'user-owner': ownerUser,
  'user-seller-a': sellerA,
  'user-seller-b': sellerB,
  'user-seller-x': sellerOtherShop,
};

// Two sales by Seller A on Dec 1, one by Seller B, one by a seller in
// another shop (must never leak into shop-1 reports).
const salesRows = [
  {
    id: 'sale-1', shopId: 'shop-1', sellerId: 'user-seller-a', status: 'COMPLETED',
    paymentMethod: 'CASH', discount: 5, totalAmount: 95, createdAt: D('2026-12-01T10:00:00Z'),
    saleItems: [line('i1', 'p1', 'Widget', 1, 40, 100, 5, 95)],
  },
  {
    id: 'sale-2', shopId: 'shop-1', sellerId: 'user-seller-a', status: 'COMPLETED',
    paymentMethod: 'MOBILE_MONEY', discount: 10, totalAmount: 50, createdAt: D('2026-12-01T11:00:00Z'),
    saleItems: [
      line('i2', 'p2', 'Gadget', 1, 20, 40, 0, 40),
      line('i3', 'p3', 'Gizmo', 1, 10, 20, 0, 20),
    ],
  },
  {
    id: 'sale-3', shopId: 'shop-1', sellerId: 'user-seller-b', status: 'COMPLETED',
    paymentMethod: 'CARD', discount: 0, totalAmount: 30, createdAt: D('2026-12-02T09:00:00Z'),
    saleItems: [line('i4', 'p1', 'Widget', 1, 15, 30, 0, 30)],
  },
  {
    id: 'sale-4', shopId: 'shop-2', sellerId: 'user-seller-x', status: 'COMPLETED',
    paymentMethod: 'CASH', discount: 0, totalAmount: 999, createdAt: D('2026-12-01T12:00:00Z'),
    saleItems: [line('i9', 'p9', 'Other', 1, 1, 999, 0, 999)],
  },
];

// Return of sale-1's item, processed later but attributed to the original
// sale date and Seller A.
const returnRows = [
  {
    id: 'ret-1', shopId: 'shop-1', saleId: 'sale-1', itemId: 'i1', status: 'RETURNED',
    createdAt: D('2026-12-05T09:00:00Z'),
    sale: {
      id: 'sale-1', sellerId: 'user-seller-a', status: 'COMPLETED',
      totalAmount: 95, paymentMethod: 'CASH',
      saleItems: [line('i1', 'p1', 'Widget', 1, 40, 100, 5, 95)],
    },
  },
];

const membershipsRows = [
  { userId: 'user-seller-a', shopId: 'shop-1', role: 'SELLER', active: true, user: { id: 'user-seller-a', name: 'Seller A', email: 'a@shop.com', active: true } },
  { userId: 'user-seller-b', shopId: 'shop-1', role: 'SELLER', active: false, user: { id: 'user-seller-b', name: 'Seller B', email: 'b@shop.com', active: true } },
];

const inRange = (value: Date, filter: any) =>
  (!filter?.gte || value >= filter.gte) && (!filter?.lte || value <= filter.lte);

vi.mock('../src/lib/prisma.js', () => {
  const applyMemberships = (user: any, include?: any) => {
    const memberships = user.memberships ?? [];
    const activeOnly = include?.memberships?.where?.active === true;
    return {
      ...user,
      memberships: (activeOnly ? memberships.filter((m: any) => m.active) : memberships).map((m: any) => ({ ...m })),
    };
  };

  return {
    default: {
      user: {
        findUnique: vi.fn(async ({ where, include, select }: any) => {
          const found = allUsers[where?.id] ?? Object.values(allUsers).find((u) => u.email === where?.email);
          if (!found) return null;
          if (select) {
            const out: any = {};
            for (const key of Object.keys(select)) if (select[key]) out[key] = (found as any)[key];
            return out;
          }
          return applyMemberships(found, include);
        }),
      },
      sale: {
        findMany: vi.fn(async ({ where, include }: any = {}) => {
          state.saleFindManyArgs.push(where);
          return salesRows
            .filter((s) => !where?.shopId || s.shopId === where.shopId)
            .filter((s) => !where?.sellerId || s.sellerId === where.sellerId)
            .filter((s) => !where?.status || s.status === where.status)
            .filter((s) => !where?.createdAt || inRange(s.createdAt, where.createdAt))
            .map((s) => ({ ...s, saleItems: s.saleItems.map((l) => ({ ...l })) }));
        }),
        count: vi.fn(async ({ where }: any = {}) =>
          salesRows.filter((s) => (!where?.shopId || s.shopId === where.shopId) && (!where?.sellerId || s.sellerId === where.sellerId)).length,
        ),
      },
      returnRecord: {
        findMany: vi.fn(async ({ where, include }: any = {}) => {
          state.returnFindManyArgs.push(where);
          return returnRows.filter((r) => {
            if (where?.shopId && r.shopId !== where.shopId) return false;
            if (where?.status && r.status !== where.status) return false;
            const saleFilter = where?.sale?.is;
            if (saleFilter) {
              if (saleFilter.sellerId && r.sale.sellerId !== saleFilter.sellerId) return false;
              if (saleFilter.createdAt && !inRange(r.sale ? D('2026-12-01T10:00:00Z') : r.createdAt, saleFilter.createdAt)) {
                // sale-1 createdAt Dec 1 — emulate per-record sale date.
                const saleDate = r.saleId === 'sale-1' ? D('2026-12-01T10:00:00Z') : r.createdAt;
                if (!inRange(saleDate, saleFilter.createdAt)) return false;
              }
            }
            return true;
          });
        }),
      },
      userShopAccess: {
        findMany: vi.fn(async ({ where }: any = {}) =>
          membershipsRows.filter((m) => (!where?.shopId || m.shopId === where.shopId) && (!where?.role || m.role === where.role)),
        ),
        findUnique: vi.fn(async ({ where }: any) => {
          const m = membershipsRows.find((x) => x.userId === where?.userId_shopId?.userId && x.shopId === where?.userId_shopId?.shopId);
          return m ? { ...m, user: { ...m.user } } : null;
        }),
      },
    },
  };
});

import { buildServer } from '../src/app.js';

let app: Awaited<ReturnType<typeof buildServer>>;
let ownerToken: string;
let sellerToken: string;

const headers = (token: string) => ({
  authorization: `Bearer ${token}`,
  'content-type': 'application/json',
});

const overview = (token: string, qs = 'shopId=shop-1') =>
  app.inject({ method: 'GET', url: `/api/reports/by-seller?${qs}`, headers: headers(token) });

const detail = (token: string, sellerId: string, qs = 'shopId=shop-1') =>
  app.inject({ method: 'GET', url: `/api/reports/by-seller/${sellerId}?${qs}`, headers: headers(token) });

describe('Seller performance reports', () => {
  beforeAll(async () => {
    app = await buildServer();
    ownerToken = app.jwt.sign({ sub: 'user-owner' });
    sellerToken = app.jwt.sign({ sub: 'user-seller-a' });
    // Seller fixtures need verified contact fields for requireAuth.
    for (const u of [sellerA, sellerB, sellerOtherShop]) {
      u.phone = '0911000000';
      u.emailVerifiedAt = D('2026-01-01');
      u.phoneVerifiedAt = D('2026-01-01');
      u.mustChangePassword = false;
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects sellers — owner-only financial data', async () => {
    const res = await overview(sellerToken);
    expect(res.statusCode).toBe(403);
    const res2 = await detail(sellerToken, 'user-seller-a');
    expect(res2.statusCode).toBe(403);
  });

  it('returns per-seller net metrics including an inactive member', async () => {
    const res = await overview(ownerToken);
    expect(res.statusCode).toBe(200);
    const { sellers } = res.json();
    expect(sellers).toHaveLength(2);

    const a = sellers.find((s: any) => s.sellerId === 'user-seller-a');
    // Gross revenue 95 + 50 = 145; return refund 95 → net 50.
    expect(a.revenue).toBe(50);
    // Gross profit 75; return profit 55 → net 20; margin 20/50 = 40%.
    expect(a.profit).toBe(20);
    expect(a.margin).toBe(40);
    expect(a.itemsSold).toBe(3);
    expect(a.salesCount).toBe(2);
    expect(a.returnedItems).toBe(1);
    expect(a.returnRate).toBeCloseTo(33.33, 1);

    const b = sellers.find((s: any) => s.sellerId === 'user-seller-b');
    expect(b.revenue).toBe(30);
    expect(b.profit).toBe(15);
    expect(b.membershipActive).toBe(false);

    // Other shop's seller never appears.
    expect(sellers.find((s: any) => s.sellerId === 'user-seller-x')).toBeUndefined();
  });

  it('scopes detail to the requested seller with products, activity, returns, payments', async () => {
    const res = await detail(ownerToken, 'user-seller-a', 'shopId=shop-1&granularity=day');
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.seller.name).toBe('Seller A');
    expect(body.summary.itemsSold).toBe(3);
    expect(body.summary.salesCount).toBe(2);
    expect(body.summary.revenue).toBe(50);
    expect(body.summary.profit).toBe(20);
    // sale-1: 5 sale-level + 5 line-level; sale-2: 10 sale-level.
    expect(body.summary.discounts).toBe(20);
    expect(body.summary.returnedItems).toBe(1);
    expect(body.summary.avgTransactionValue).toBe(25); // 50 / 2

    // Products sorted by revenue: Widget 95, Gadget ~33.33, Gizmo ~16.67.
    expect(body.products).toHaveLength(3);
    expect(body.products[0].productId).toBe('p1');
    expect(body.products[0].revenue).toBe(95);
    expect(body.products[0].profit).toBe(55);

    // Activity: both Dec-1 sales in one day bucket.
    expect(body.activity.buckets).toHaveLength(1);
    expect(body.activity.buckets[0].key).toBe('2026-12-01');
    expect(body.activity.buckets[0].revenue).toBe(145);
    expect(body.activity.buckets[0].transactions).toBe(2);

    // Returns attributed to Seller A's original sale.
    expect(body.returns.returnedItems).toBe(1);
    expect(body.returns.topReturnedProducts[0].productId).toBe('p1');
    expect(body.returns.topReturnedProducts[0].refundRevenue).toBe(95);

    // Payment split.
    expect(body.payments).toHaveLength(2);
    expect(body.payments[0].method).toBe('CASH');
    expect(body.payments[0].revenue).toBe(95);
  });

  it('applies the date range to sales AND their returns', async () => {
    const res = await overview(ownerToken, 'shopId=shop-1&from=2026-12-02T00:00:00Z');
    expect(res.statusCode).toBe(200);
    const { sellers } = res.json();
    const a = sellers.find((s: any) => s.sellerId === 'user-seller-a');
    // Only sale-2 (Dec 1 11:00 is BEFORE from? no — sale-2 is Dec 1 too).
    // from=Dec 2 excludes both Dec-1 sales and the return of sale-1.
    expect(a.salesCount).toBe(0);
    expect(a.revenue).toBe(0);
    expect(a.returnedItems).toBe(0);
    const b = sellers.find((s: any) => s.sellerId === 'user-seller-b');
    expect(b.revenue).toBe(30);
  });

  it('rejects sellers from other shops and unknown sellers', async () => {
    const crossShop = await overview(ownerToken, 'shopId=shop-2');
    expect(crossShop.statusCode).toBe(403); // owner has no shop-2 membership

    const unknown = await detail(ownerToken, 'user-seller-x', 'shopId=shop-1');
    expect(unknown.statusCode).toBe(404);

    const badDate = await overview(ownerToken, 'shopId=shop-1&from=not-a-date');
    expect(badDate.statusCode).toBe(400);
  });
});
