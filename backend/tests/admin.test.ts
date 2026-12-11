import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';
import * as argon2 from 'argon2';

const state = vi.hoisted(() => ({
  auditCreates: [] as any[],
  registerCreates: [] as any[],
  userUpdateData: [] as any[],
  refreshRecords: [] as any[],
  refreshRevocations: 0,
  txRefreshRevocations: 0,
  auditShouldFail: false,
  returnRecords: [] as any[],
  reportSales: [] as any[],
  membershipGroupByArgs: null as any,
  saleAggregateArgs: null as any,
  memberCreates: [] as any[],
  memberUpdates: [] as any[],
  memberDeletes: [] as any[],
  memberCreateShouldFail: false,
  userFindManyArgs: null as any,
  announcements: [] as any[],
}));

// In-memory membership store for the SUPERADMIN member-management endpoints.
const memberStore: any[] = [
  {
    id: 'mem-owner',
    userId: 'user-owner',
    shopId: 'shop-a',
    role: 'OWNER',
    active: true,
    createdByUserId: 'user-admin',
    createdAt: new Date('2026-01-01'),
    user: { id: 'user-owner', name: 'Shop Owner', email: 'owner@shop.com', active: true, mustChangePassword: false, platformRole: null },
    createdBy: { id: 'user-admin', name: 'Platform Admin', email: 'root@platform.com', platformRole: 'SUPERADMIN' },
    shop: { id: 'shop-a', name: 'Shop A', status: 'ACTIVE' },
  },
  {
    id: 'mem-seller',
    userId: 'user-seller',
    shopId: 'shop-a',
    role: 'SELLER',
    active: true,
    createdByUserId: 'user-owner',
    createdAt: new Date('2026-01-02'),
    user: { id: 'user-seller', name: 'Shop Seller', email: 'seller@shop.com', active: true, mustChangePassword: false, platformRole: null },
    createdBy: { id: 'user-owner', name: 'Shop Owner', email: 'owner@shop.com', platformRole: null },
    shop: { id: 'shop-a', name: 'Shop A', status: 'ACTIVE' },
  },
];

const findMembership = (where: any) => {
  if (where?.userId_shopId) {
    return memberStore.find(
      (m) => m.userId === where.userId_shopId.userId && m.shopId === where.userId_shopId.shopId,
    ) ?? null;
  }
  if (where?.id) return memberStore.find((m) => m.id === where.id) ?? null;
  return null;
};

const memberWhereFilter = (where: any) =>
  memberStore.filter((m) => {
    if (where?.shopId && m.shopId !== where.shopId) return false;
    if (where?.userId && m.userId !== where.userId) return false;
    if (where?.role && m.role !== where.role) return false;
    if (where?.active !== undefined && m.active !== where.active) return false;
    if (where?.id?.not && m.id === where.id.not) return false;
    return true;
  });

const superadminUser = {
  id: 'user-admin',
  name: 'Platform Admin',
  email: 'root@platform.com',
  active: true,
  phone: '0911000000',
  emailVerifiedAt: new Date('2026-01-01'),
  phoneVerifiedAt: new Date('2026-01-01'),
  mustChangePassword: false,
  platformRole: 'SUPERADMIN',
  archivedAt: null as Date | null,
  passwordHash: '',
  createdAt: new Date(),
  memberships: [],
};

const shopA = { id: 'shop-a', name: 'Shop A', currency: 'ETB', status: 'ACTIVE', createdAt: new Date(), updatedAt: new Date() };
const shopB = { id: 'shop-b', name: 'Shop B', currency: 'ETB', status: 'SUSPENDED', createdAt: new Date(), updatedAt: new Date() };

const ownerUser = {
  id: 'user-owner',
  name: 'Shop Owner',
  email: 'owner@shop.com',
  active: true,
  phone: '0911000000',
  emailVerifiedAt: new Date('2026-01-01'),
  phoneVerifiedAt: new Date('2026-01-01'),
  mustChangePassword: false,
  platformRole: null,
  archivedAt: null as Date | null,
  passwordHash: '',
  createdAt: new Date(),
  memberships: [
    { shopId: 'shop-a', role: 'OWNER', active: true, shop: { ...shopA } },
  ],
};

const sellerUser = {
  id: 'user-seller',
  name: 'Shop Seller',
  email: 'seller@shop.com',
  active: true,
  phone: '0911000000',
  emailVerifiedAt: new Date('2026-01-01'),
  phoneVerifiedAt: new Date('2026-01-01'),
  mustChangePassword: false,
  platformRole: null,
  archivedAt: null as Date | null,
  passwordHash: '',
  createdAt: new Date(),
  memberships: [
    { shopId: 'shop-a', role: 'SELLER', active: true, shop: { ...shopA } },
  ],
};

// A second platform admin so last-SUPERADMIN guard paths can be exercised.
const admin2User = {
  id: 'user-admin2',
  name: 'Second Admin',
  email: 'admin2@platform.com',
  active: true,
  archivedAt: null,
  phone: '0911000002',
  emailVerifiedAt: new Date('2026-01-01'),
  phoneVerifiedAt: new Date('2026-01-01'),
  mustChangePassword: false,
  platformRole: 'SUPERADMIN',
  passwordHash: '',
  createdAt: new Date(),
  memberships: [],
};

const allUsers: Record<string, any> = {
  'user-admin': superadminUser,
  'user-admin2': admin2User,
  'user-owner': ownerUser,
  'user-seller': sellerUser,
};

const withMemberships = (user: any) => ({
  ...user,
  memberships: (user.memberships ?? []).filter((m: any) => m.active !== false),
});

const tx = {
  shop: {
    create: vi.fn(async ({ data }: any) => ({ id: 'shop-new', ...data })),
    update: vi.fn(async ({ where, data }: any) => ({
      ...(where.id === 'shop-a' ? shopA : shopB),
      ...data,
    })),
    findUnique: vi.fn(async ({ where }: any) =>
      where?.id === 'shop-a' ? { id: 'shop-a', status: 'ACTIVE' } : where?.id === 'shop-b' ? { id: 'shop-b', status: 'SUSPENDED' } : null,
    ),
  },
  user: {
    create: vi.fn(async ({ data }: any) => {
      state.registerCreates.push(data);
      return {
        id: 'user-new',
        name: data.name,
        email: data.email,
        active: true,
        mustChangePassword: false,
        platformRole: data.platformRole ?? null,
        memberships: [
          { shopId: 'shop-new', role: 'OWNER', active: true, shop: { id: 'shop-new', name: 'Shop' } },
        ],
      };
    }),
    update: vi.fn(async ({ where, data }: any) => {
      state.userUpdateData.push(data);
      const user = allUsers[where.id];
      if (user) Object.assign(user, data);
      return user ? withMemberships(user) : null;
    }),
    // Supports the last-active-SUPERADMIN guard: counts matching users,
    // honoring platformRole/active/archivedAt/id-not filters.
    count: vi.fn(async ({ where }: any = {}) =>
      Object.values(allUsers).filter((u: any) => {
        if (where?.platformRole && u.platformRole !== where.platformRole) return false;
        if (where?.active !== undefined && u.active !== where.active) return false;
        if (where?.archivedAt === null && u.archivedAt != null) return false;
        if (where?.id?.not && u.id === where.id.not) return false;
        return true;
      }).length,
    ),
  },
  userShopAccess: {
    create: vi.fn(async ({ data }: any) => {
      if (state.memberCreateShouldFail) throw new Error('membership create failed');
      state.memberCreates.push(data);
      const created = {
        id: `mem-${memberStore.length + 1}`,
        ...data,
        createdAt: new Date(),
        user: allUsers[data.userId]
          ? { id: allUsers[data.userId].id, name: allUsers[data.userId].name, email: allUsers[data.userId].email, active: allUsers[data.userId].active, mustChangePassword: false, platformRole: allUsers[data.userId].platformRole ?? null }
          : { id: data.userId, name: 'Unknown', email: '', active: true, mustChangePassword: false, platformRole: null },
        createdBy: data.createdByUserId ? { id: data.createdByUserId, name: 'Actor', email: 'actor@x.com', platformRole: null } : null,
      };
      memberStore.push(created);
      return created;
    }),
    update: vi.fn(async ({ where, data }: any) => {
      state.memberUpdates.push({ where, data });
      const m = memberStore.find((x) => x.id === where.id);
      if (m) Object.assign(m, data);
      return m;
    }),
    delete: vi.fn(async ({ where }: any) => {
      state.memberDeletes.push(where);
      const idx = memberStore.findIndex((x) => x.id === where.id);
      if (idx >= 0) memberStore.splice(idx, 1);
      return {};
    }),
    count: vi.fn(async ({ where }: any = {}) => memberWhereFilter(where ?? {}).length),
  },
  refreshToken: {
    create: vi.fn(async () => ({})),
    updateMany: vi.fn(async () => {
      state.txRefreshRevocations += 1;
      return { count: 1 };
    }),
  },
  auditLog: {
    create: vi.fn(async ({ data }: any) => {
      if (state.auditShouldFail) {
        throw new Error('audit write failed');
      }
      state.auditCreates.push(data);
      return { id: 'audit-1', ...data };
    }),
  },
  announcement: {
    create: vi.fn(async ({ data }: any) => {
      const created = { id: `ann-tx-${state.announcements.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date(), createdBy: null };
      state.announcements.push(created);
      return created;
    }),
    update: vi.fn(async ({ where, data }: any) => {
      const a = state.announcements.find((x: any) => x.id === where.id);
      if (a) Object.assign(a, data, { updatedAt: new Date() });
      return a ?? null;
    }),
    delete: vi.fn(async ({ where }: any) => {
      const idx = state.announcements.findIndex((x: any) => x.id === where.id);
      if (idx >= 0) state.announcements.splice(idx, 1);
      return {};
    }),
  },
};

vi.mock('../src/lib/prisma.js', () => ({
  default: {
    user: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where?.email) {
          const found = Object.values(allUsers).find((u) => u.email === String(where.email).toLowerCase());
          return found ? withMemberships(found) : null;
        }
        const found = allUsers[where?.id];
        return found ? withMemberships(found) : null;
      }),
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async (args: any) => {
        state.userFindManyArgs = args;
        return [
          withMemberships(superadminUser),
          withMemberships(ownerUser),
          withMemberships(sellerUser),
        ];
      }),
      count: vi.fn(async () => 3),
      groupBy: vi.fn(async () => [
        { active: true, archivedAt: null, _count: { _all: 3 } },
      ]),
      create: vi.fn(async ({ data }: any) => {
        state.registerCreates.push(data);
        return { id: 'user-new', ...data };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        state.userUpdateData.push(data);
        const user = allUsers[where.id];
        if (user) Object.assign(user, data);
        return user ? withMemberships(user) : null;
      }),
    },
    userShopAccess: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        memberWhereFilter(where ?? {}).map((m) => ({
          ...m,
          user: m.user,
          createdBy: m.createdBy ?? null,
        })),
      ),
      findUnique: vi.fn(async ({ where }: any) => findMembership(where)),
      findFirst: vi.fn(async ({ where }: any = {}) => {
        const candidates = memberWhereFilter(where ?? {});
        // findFirst in routes passes { id, shopId } — replicate that filter.
        return (
          candidates.find((m) => {
            if (where?.id && m.id !== where.id) return false;
            if (where?.shopId && m.shopId !== where.shopId) return false;
            return true;
          }) ?? null
        );
      }),
      create: vi.fn(async ({ data }: any) => {
        state.memberCreates.push(data);
        const created = {
          id: `mem-${memberStore.length + 1}`,
          ...data,
          createdAt: new Date(),
          user: allUsers[data.userId]
            ? { id: allUsers[data.userId].id, name: allUsers[data.userId].name, email: allUsers[data.userId].email, active: allUsers[data.userId].active, mustChangePassword: false, platformRole: allUsers[data.userId].platformRole ?? null }
            : { id: data.userId, name: 'Unknown', email: '', active: true, mustChangePassword: false, platformRole: null },
          createdBy: data.createdByUserId ? { id: data.createdByUserId, name: 'Actor', email: 'actor@x.com', platformRole: null } : null,
        };
        memberStore.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        state.memberUpdates.push({ where, data });
        const m = memberStore.find((x) => x.id === where.id);
        if (m) Object.assign(m, data);
        return m;
      }),
      delete: vi.fn(async ({ where }: any) => {
        state.memberDeletes.push(where);
        const idx = memberStore.findIndex((x) => x.id === where.id);
        if (idx >= 0) memberStore.splice(idx, 1);
        return {};
      }),
      count: vi.fn(async ({ where }: any = {}) => memberWhereFilter(where ?? {}).length),
      groupBy: vi.fn(async (args: any) => {
        state.membershipGroupByArgs = args;
        return [
          { role: 'OWNER', _count: { _all: 1 } },
          { role: 'SELLER', _count: { _all: 1 } },
        ];
      }),
    },
    shop: {
      findMany: vi.fn(async () => [
        {
          ...shopA,
          _count: { memberships: 2, products: 3, items: 10, sales: 4 },
          memberships: [{ user: { id: 'user-owner', name: 'Shop Owner', email: 'owner@shop.com', active: true } }],
        },
        {
          ...shopB,
          _count: { memberships: 1, products: 0, items: 0, sales: 0 },
          memberships: [],
        },
      ]),
      findUnique: vi.fn(async ({ where }: any) => {
        if (where?.id === 'shop-a') return { ...shopA, _count: { memberships: 2, products: 3, items: 10, sales: 4 } };
        if (where?.id === 'shop-b') return { ...shopB, _count: { memberships: 1, products: 0, items: 0, sales: 0 } };
        return null;
      }),
      update: vi.fn(async ({ where, data }: any) => ({ ...(where.id === 'shop-a' ? shopA : shopB), ...data })),
      count: vi.fn(async () => 2),
      groupBy: vi.fn(async () => [
        { status: 'ACTIVE', _count: { _all: 1 } },
        { status: 'SUSPENDED', _count: { _all: 1 } },
      ]),
    },
    item: {
      count: vi.fn(async () => 7),
      groupBy: vi.fn(async () => [
        { status: 'IN_STOCK', _count: { _all: 5 } },
        { status: 'SOLD', _count: { _all: 2 } },
      ]),
    },
    sale: {
      count: vi.fn(async () => 4),
      findMany: vi.fn(async () => state.reportSales),
      aggregate: vi.fn(async (args: any) => {
        state.saleAggregateArgs = args;
        return { _sum: { totalAmount: 5000, profit: 1200 } };
      }),
      groupBy: vi.fn(async () => [
        { shopId: 'shop-a', _sum: { totalAmount: 5000 }, _count: { _all: 4 } },
      ]),
    },
    returnRecord: {
      findMany: vi.fn(async () => state.returnRecords),
    },
    expense: {
      aggregate: vi.fn(async () => ({ _sum: { amount: 300 } })),
    },
    announcement: {
      findMany: vi.fn(async () => state.announcements),
      findUnique: vi.fn(async ({ where }: any) => state.announcements.find((a: any) => a.id === where?.id) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const created = {
          id: `ann-${state.announcements.length + 1}`,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
          createdBy: null,
        };
        state.announcements.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const a = state.announcements.find((x: any) => x.id === where.id);
        if (a) Object.assign(a, data, { updatedAt: new Date() });
        return a ?? null;
      }),
      delete: vi.fn(async ({ where }: any) => {
        const idx = state.announcements.findIndex((x: any) => x.id === where.id);
        if (idx >= 0) state.announcements.splice(idx, 1);
        return {};
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        state.auditCreates.push(data);
        return { id: 'audit-1', ...data };
      }),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
    },
    refreshToken: {
      create: vi.fn(async () => ({})),
      findMany: vi.fn(async () => state.refreshRecords),
      update: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => {
        state.refreshRevocations += 1;
        return { count: 1 };
      }),
    },
    $transaction: vi.fn(async (cb: any) => cb(tx)),
  },
}));

import { buildServer } from '../src/app.js';
import prisma from '../src/lib/prisma.js';

let app: Awaited<ReturnType<typeof buildServer>>;
let adminToken: string;
let ownerToken: string;
let sellerToken: string;

const headers = (token?: string) => ({
  ...(token ? { authorization: `Bearer ${token}` } : {}),
  'content-type': 'application/json',
});

describe('SUPERADMIN platform access', () => {
  beforeAll(async () => {
    app = await buildServer();
    ownerUser.passwordHash = await argon2.hash('OwnerPass123');
    sellerUser.passwordHash = await argon2.hash('SellerPass123');
    superadminUser.passwordHash = await argon2.hash('AdminPass123');
    adminToken = app.jwt.sign({ sub: 'user-admin' });
    ownerToken = app.jwt.sign({ sub: 'user-owner' });
    sellerToken = app.jwt.sign({ sub: 'user-seller' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('lets SUPERADMIN list all shops via GET /api/shops', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(adminToken) });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.shops).toHaveLength(2);
    expect(body.shops.map((s: any) => s.id)).toEqual(['shop-a', 'shop-b']);
    expect(body.shops[0].status).toBeDefined();
  });

  it('keeps GET /api/shops membership-scoped for OWNER', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(ownerToken) });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.shops).toHaveLength(1);
    expect(body.shops[0].id).toBe('shop-a');
    expect(body.shops[0].role).toBe('OWNER');
  });

  it('lets SUPERADMIN read platform stats', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/admin/stats', headers: headers(adminToken) });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.shops).toBe(2);
    expect(body.users).toBe(3);
    expect(body.totalRevenue).toBe(5000);
    expect(body.returnedCount).toBe(0);
  });

  it('counts only active memberships and completed sales in stats', async () => {
    state.membershipGroupByArgs = null;
    state.saleAggregateArgs = null;
    const response = await app.inject({ method: 'GET', url: '/api/admin/stats', headers: headers(adminToken) });
    expect(response.statusCode).toBe(200);
    expect(state.membershipGroupByArgs?.where?.active).toBe(true);
    expect(state.saleAggregateArgs?.where?.status).toBe('COMPLETED');
  });

  // Discounted two-line sale fixture: line totals 1000 + 500 = 1500,
  // sale-level discount brings grandTotal to 1200 -> per-line ratio 0.8.
  const discountedSale = (id = 'sale-1', totalAmount = 1200) => ({
    id,
    status: 'COMPLETED',
    totalAmount,
    saleItems: [
      { itemId: 'i1', totalAmount: 1000, costPrice: 400, quantity: 1 },
      { itemId: 'i2', totalAmount: 500, costPrice: 200, quantity: 1 },
    ],
  });

  const returnRecord = (itemId: string, saleId: string | null, sale: any) => ({
    id: `ret-${itemId}-${saleId ?? 'legacy'}`,
    itemId,
    saleId,
    status: 'RETURNED',
    sale,
  });

  it('allocates the sale-level discount proportionally for a single returned item', async () => {
    state.returnRecords = [returnRecord('i1', 'sale-1', discountedSale())];
    try {
      const response = await app.inject({ method: 'GET', url: '/api/admin/stats', headers: headers(adminToken) });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      // refund = 1000 * (1200/1500) = 800; cost 400 -> profit effect 400
      expect(body.grossRevenue).toBe(5000);
      expect(body.grossProfit).toBe(1200);
      expect(body.returnedCount).toBe(1);
      expect(body.unmatchedReturns).toBe(0);
      expect(body.returnedRevenue).toBe(800);
      expect(body.returnedProfit).toBe(400);
      expect(body.totalRevenue).toBe(4200);
      expect(body.totalProfit).toBe(800);
    } finally {
      state.returnRecords = [];
    }
  });

  it('nets multiple returns from the same discounted sale without double-allocating the discount', async () => {
    state.returnRecords = [
      returnRecord('i1', 'sale-1', discountedSale()),
      returnRecord('i2', 'sale-1', discountedSale()),
    ];
    try {
      const response = await app.inject({ method: 'GET', url: '/api/admin/stats', headers: headers(adminToken) });
      const body = response.json();
      // refunds: 800 + 400 = 1200 (= full grandTotal); costs: 400 + 200 = 600
      expect(body.returnedCount).toBe(2);
      expect(body.returnedRevenue).toBe(1200);
      expect(body.returnedProfit).toBe(600);
      expect(body.totalRevenue).toBe(3800);
      expect(body.totalProfit).toBe(600);
    } finally {
      state.returnRecords = [];
    }
  });

  it('counts a return-resale-return cycle independently per sale', async () => {
    const secondCycleSale = {
      id: 'sale-2',
      status: 'COMPLETED',
      totalAmount: 300,
      saleItems: [{ itemId: 'i1', totalAmount: 300, costPrice: 100, quantity: 1 }],
    };
    state.returnRecords = [
      returnRecord('i1', 'sale-1', discountedSale()),
      returnRecord('i1', 'sale-2', secondCycleSale),
    ];
    try {
      const response = await app.inject({ method: 'GET', url: '/api/admin/stats', headers: headers(adminToken) });
      const body = response.json();
      // 800 (sale-1 share) + 300 (full second-cycle line, ratio 1) = 1100
      expect(body.returnedCount).toBe(2);
      expect(body.returnedRevenue).toBe(1100);
      expect(body.returnedProfit).toBe(600); // (800-400) + (300-100)
      expect(body.totalRevenue).toBe(3900);
      expect(body.totalProfit).toBe(600);
    } finally {
      state.returnRecords = [];
    }
  });

  it('excludes legacy returns with null saleId and reports them as unmatched', async () => {
    state.returnRecords = [returnRecord('i-legacy', null, null)];
    try {
      const response = await app.inject({ method: 'GET', url: '/api/admin/stats', headers: headers(adminToken) });
      const body = response.json();
      expect(body.returnedCount).toBe(0);
      expect(body.unmatchedReturns).toBe(1);
      expect(body.totalRevenue).toBe(5000);
      expect(body.totalProfit).toBe(1200);
    } finally {
      state.returnRecords = [];
    }
  });

  it('agrees with the shop-level profit report on net revenue and profit', async () => {
    const sale = discountedSale();
    state.reportSales = [sale];
    state.returnRecords = [returnRecord('i1', 'sale-1', sale)];
    vi.mocked(prisma.sale.aggregate).mockResolvedValueOnce({ _sum: { totalAmount: 1200, profit: 600 } } as any);
    try {
      const adminRes = await app.inject({ method: 'GET', url: '/api/admin/stats', headers: headers(adminToken) });
      const reportRes = await app.inject({
        method: 'GET',
        url: '/api/reports/profit?shopId=shop-a',
        headers: headers(ownerToken),
      });
      expect(adminRes.statusCode).toBe(200);
      expect(reportRes.statusCode).toBe(200);
      const admin = adminRes.json();
      const report = reportRes.json();
      // admin: 1200 - 800 = 400 revenue, 600 - 400 = 200 profit
      // report: grossRevenue 1200, grossCogs 600 -> net revenue 400, cogs 200, grossProfit 200
      expect(admin.totalRevenue).toBe(report.totalRevenue);
      expect(admin.totalRevenue).toBe(400);
      expect(admin.totalProfit).toBe(report.grossProfit);
      expect(admin.totalProfit).toBe(200);
      expect(report.costOfGoodsSold).toBe(200);
    } finally {
      state.returnRecords = [];
      state.reportSales = [];
    }
  });

  it('returns zeroed stats on an empty platform', async () => {
    vi.mocked(prisma.shop.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.userShopAccess.groupBy).mockResolvedValueOnce([]);
    vi.mocked(prisma.item.groupBy).mockResolvedValueOnce([]);
    vi.mocked(prisma.sale.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.sale.aggregate).mockResolvedValueOnce({ _sum: { totalAmount: null, profit: null } } as any);
    vi.mocked(prisma.expense.aggregate).mockResolvedValueOnce({ _sum: { amount: null } } as any);

    const response = await app.inject({ method: 'GET', url: '/api/admin/stats', headers: headers(adminToken) });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.shops).toBe(0);
    expect(body.users).toBe(0);
    expect(body.memberships).toEqual({});
    expect(body.items).toEqual({});
    expect(body.completedSales).toBe(0);
    expect(body.totalRevenue).toBe(0);
    expect(body.totalProfit).toBe(0);
    expect(body.returnedCount).toBe(0);
    expect(body.totalExpenses).toBe(0);
  });

  it.each([
    ['OWNER', () => ownerToken],
    ['SELLER', () => sellerToken],
  ])('blocks %s from platform admin endpoints', async (_role, getToken) => {
    const token = getToken();
    for (const url of ['/api/admin/stats', '/api/admin/users', '/api/admin/audit-logs', '/api/admin/shops/shop-a']) {
      const response = await app.inject({ method: 'GET', url, headers: headers(token) });
      expect(response.statusCode).toBe(403);
    }
  });

  it('rejects unauthenticated admin access', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/admin/stats' });
    expect(response.statusCode).toBe(401);
  });

  it('lets SUPERADMIN view any shop details', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/admin/shops/shop-b', headers: headers(adminToken) });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.shop.id).toBe('shop-b');
    expect(body.shop.status).toBe('SUSPENDED');
    expect(body.shop.memberCount).toBe(1);
  });

  it('lets SUPERADMIN suspend a shop and writes an audit log', async () => {
    state.auditCreates.length = 0;
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/admin/shops/shop-a/status',
      headers: headers(adminToken),
      payload: { status: 'SUSPENDED' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().shop.status).toBe('SUSPENDED');
    expect(state.auditCreates).toHaveLength(1);
    expect(state.auditCreates[0].action).toBe('shop.status.update');
    expect(state.auditCreates[0].actorEmail).toBe('root@platform.com');
  });

  it('blocks OWNER from suspending shops', async () => {
    state.auditCreates.length = 0;
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/admin/shops/shop-a/status',
      headers: headers(ownerToken),
      payload: { status: 'SUSPENDED' },
    });
    expect(response.statusCode).toBe(403);
    expect(state.auditCreates).toHaveLength(0);
  });

  it('suspension blocks shop members from shop-scoped APIs', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/shops/shop-b', headers: headers(ownerToken) });
    // owner is not a member of shop-b at all -> still 403
    expect(response.statusCode).toBe(403);

    // shop-b is SUSPENDED; give owner a temporary membership to prove the check
    ownerUser.memberships.push({ shopId: 'shop-b', role: 'OWNER', active: true, shop: { ...shopB } });
    const suspended = await app.inject({ method: 'GET', url: '/api/shops/shop-b', headers: headers(ownerToken) });
    expect(suspended.statusCode).toBe(403);
    expect(suspended.json().message).toContain('suspended');
    ownerUser.memberships.pop();
  });

  it('lists platform users without sensitive fields', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/admin/users?page=1&pageSize=10', headers: headers(adminToken) });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.users).toHaveLength(3);
    expect(body.total).toBe(3);
    expect(JSON.stringify(body)).not.toContain('passwordHash');
    expect(JSON.stringify(body)).not.toContain('refreshToken');
    const admin = body.users.find((u: any) => u.id === 'user-admin');
    expect(admin.platformRole).toBe('SUPERADMIN');
    expect(admin.memberships).toHaveLength(0);
    expect(admin.verified).toBe(true);
    expect(body.users.every((u: any) => typeof u.verified === 'boolean')).toBe(true);
  });

  it('applies the verified filter server-side', async () => {
    state.userFindManyArgs = null;
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/users?verified=verified',
      headers: headers(adminToken),
    });
    expect(response.statusCode).toBe(200);
    const clause = state.userFindManyArgs.where.AND?.find((c: any) => c.OR);
    expect(clause).toBeTruthy();
    expect(clause.OR).toContainEqual({ platformRole: 'SUPERADMIN' });
    expect(clause.OR).toContainEqual({
      memberships: { some: { createdBy: { platformRole: 'SUPERADMIN' } } },
    });
  });

  it('lets SUPERADMIN deactivate a user and writes an audit log', async () => {
    state.auditCreates.length = 0;
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/admin/users/user-seller/status',
      headers: headers(adminToken),
      payload: { active: false },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().user.active).toBe(false);
    expect(state.auditCreates[0].action).toBe('user.status.update');
    sellerUser.active = true; // restore fixture
  });

  it('prevents SUPERADMIN from deactivating their own account', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/admin/users/user-admin/status',
      headers: headers(adminToken),
      payload: { active: false },
    });
    expect(response.statusCode).toBe(400);
  });

  it('SUPERADMIN can log in with no shop memberships', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: headers(),
      payload: { email: 'root@platform.com', password: 'AdminPass123' },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.user.platformRole).toBe('SUPERADMIN');
    expect(body.user.memberships).toHaveLength(0);
    expect(JSON.stringify(body)).not.toContain('passwordHash');
  });

  it('public registration cannot create a SUPERADMIN', async () => {
    state.registerCreates.length = 0;
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: headers(),
      payload: {
        name: 'Sneaky Admin',
        email: 'sneaky@example.com',
        password: 'Password123',
        shopName: 'Sneaky Shop',
        currency: 'ETB',
        platformRole: 'SUPERADMIN',
      },
    });
    expect([200, 201]).toContain(response.statusCode);
    expect(state.registerCreates.length).toBeGreaterThan(0);
    for (const created of state.registerCreates) {
      expect(created.platformRole).toBeUndefined();
    }
  });

  it('profile updates cannot self-promote to SUPERADMIN', async () => {
    state.userUpdateData.length = 0;
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(ownerToken),
      payload: { name: 'Renamed Owner', platformRole: 'SUPERADMIN' },
    });
    expect(response.statusCode).toBe(200);
    for (const data of state.userUpdateData) {
      expect(data.platformRole).toBeUndefined();
    }
  });

  it('existing OWNER shop isolation still works', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/admin/shops/shop-a', headers: headers(ownerToken) });
    expect(response.statusCode).toBe(403);

    const ownShop = await app.inject({ method: 'GET', url: '/api/shops/shop-a', headers: headers(ownerToken) });
    expect(ownShop.statusCode).toBe(200);
  });

  it('lets an active user refresh tokens normally', async () => {
    state.refreshRecords = [{
      id: 'rt-active',
      userId: 'user-seller',
      tokenHash: await argon2.hash('rt-valid-token-123456'),
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
      user: { ...sellerUser, active: true },
    }];

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: headers(),
      payload: { refreshToken: 'rt-valid-token-123456' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().accessToken).toBeTruthy();
    expect(response.json().refreshToken).toBeTruthy();
  });

  it('rejects refresh for a deactivated user and revokes their tokens', async () => {
    state.refreshRecords = [{
      id: 'rt-dead',
      userId: 'user-seller',
      tokenHash: await argon2.hash('rt-dead-token-123456'),
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
      user: { ...sellerUser, active: false },
    }];
    state.refreshRevocations = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: headers(),
      payload: { refreshToken: 'rt-dead-token-123456' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().message).toContain('inactive');
    expect(state.refreshRevocations).toBe(1);
    expect(response.json().accessToken).toBeUndefined();
  });

  it('revokes outstanding refresh tokens when admin deactivates a user', async () => {
    state.txRefreshRevocations = 0;
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/admin/users/user-seller/status',
      headers: headers(adminToken),
      payload: { active: false },
    });
    expect(response.statusCode).toBe(200);
    expect(state.txRefreshRevocations).toBe(1);
    sellerUser.active = true; // restore fixture
  });

  it('rolls back the shop status change when audit insertion fails', async () => {
    state.auditCreates.length = 0;
    state.auditShouldFail = true;
    try {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/admin/shops/shop-a/status',
        headers: headers(adminToken),
        payload: { status: 'SUSPENDED' },
      });
      expect(response.statusCode).toBe(500);
      // The mutation ran inside the transaction and the audit write threw, so
      // Prisma rolls the whole transaction back — no audit row, no status change.
      expect(state.auditCreates).toHaveLength(0);
    } finally {
      state.auditShouldFail = false;
    }
  });

  it('rolls back the user status change when audit insertion fails', async () => {
    state.auditCreates.length = 0;
    state.auditShouldFail = true;
    try {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/admin/users/user-seller/status',
        headers: headers(adminToken),
        payload: { active: false },
      });
      expect(response.statusCode).toBe(500);
      expect(state.auditCreates).toHaveLength(0);
    } finally {
      state.auditShouldFail = false;
      sellerUser.active = true;
    }
  });

  it('lists shop members with roles, status, and added-by info', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/shops/shop-a/members',
      headers: headers(adminToken),
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.shop.id).toBe('shop-a');
    expect(body.members.length).toBeGreaterThanOrEqual(2);
    const owner = body.members.find((m: any) => m.role === 'OWNER');
    expect(owner.addedBy.platformRole).toBe('SUPERADMIN');
    expect(JSON.stringify(body)).not.toContain('passwordHash');
  });

  it('lets a superadmin add an OWNER and a SELLER membership', async () => {
    state.memberCreates.length = 0;
    state.auditCreates.length = 0;

    const outsider: any = {
      id: 'user-new',
      name: 'New Owner',
      email: 'newowner@shop.com',
      active: true,
      mustChangePassword: false,
      platformRole: null,
      memberships: [],
    };
    allUsers['user-new'] = outsider;

    const asOwner = await app.inject({
      method: 'POST',
      url: '/api/admin/shops/shop-a/members',
      headers: headers(adminToken),
      payload: { userId: 'user-new', role: 'OWNER' },
    });
    expect(asOwner.statusCode).toBe(201);
    expect(asOwner.json().member.role).toBe('OWNER');
    expect(state.memberCreates[0].createdByUserId).toBe('user-admin');
    expect(state.auditCreates.some((a) => a.action === 'member.added')).toBe(true);

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/admin/shops/shop-a/members',
      headers: headers(adminToken),
      payload: { userId: 'user-does-not-exist', role: 'SELLER' },
    });
    expect(unknown.statusCode).toBe(404);
    delete allUsers['user-new'];
    // Remove the membership created above so later tests see the original store.
    const addedIdx = memberStore.findIndex((m) => m.userId === 'user-new');
    if (addedIdx >= 0) memberStore.splice(addedIdx, 1);
  });

  it('rejects duplicate memberships and invalid roles', async () => {
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/admin/shops/shop-a/members',
      headers: headers(adminToken),
      payload: { userId: 'user-seller', role: 'SELLER' },
    });
    expect(duplicate.statusCode).toBe(409);

    const badRole = await app.inject({
      method: 'POST',
      url: '/api/admin/shops/shop-a/members',
      headers: headers(adminToken),
      payload: { userId: 'user-seller', role: 'SUPERADMIN' },
    });
    expect(badRole.statusCode).toBe(400);
  });

  it('lets a superadmin change a member role and records it in audit', async () => {
    state.memberUpdates.length = 0;
    state.auditCreates.length = 0;

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/admin/shops/shop-a/members/mem-seller',
      headers: headers(adminToken),
      payload: { role: 'OWNER' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().member.role).toBe('OWNER');
    expect(state.auditCreates.some((a) => a.action === 'member.role.update')).toBe(true);
    // restore fixture
    const m = memberStore.find((x) => x.id === 'mem-seller');
    if (m) m.role = 'SELLER';
  });

  it('blocks removing the last active owner of an active shop', async () => {
    // Temporarily make mem-owner the only active owner.
    const seller = memberStore.find((x) => x.id === 'mem-seller');
    const originalRole = seller?.role;
    if (seller) seller.role = 'SELLER';

    const demote = await app.inject({
      method: 'PATCH',
      url: '/api/admin/shops/shop-a/members/mem-owner',
      headers: headers(adminToken),
      payload: { role: 'SELLER' },
    });
    expect(demote.statusCode).toBe(400);

    const remove = await app.inject({
      method: 'DELETE',
      url: '/api/admin/shops/shop-a/members/mem-owner',
      headers: headers(adminToken),
      payload: {},
    });
    expect(remove.statusCode).toBe(400);
    expect(memberStore.some((m) => m.id === 'mem-owner')).toBe(true);

    if (seller) seller.role = originalRole;
  });

  it('lets a superadmin remove a seller membership without deleting the user', async () => {
    state.memberDeletes.length = 0;
    state.auditCreates.length = 0;

    const response = await app.inject({
      method: 'DELETE',
      url: '/api/admin/shops/shop-a/members/mem-seller',
      headers: headers(adminToken),
      payload: {},
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().removed).toBe(true);
    expect(state.memberDeletes[0].id).toBe('mem-seller');
    expect(state.auditCreates.some((a) => a.action === 'member.removed')).toBe(true);
    expect(allUsers['user-seller']).toBeTruthy(); // account preserved

    // restore fixture for other tests
    memberStore.push({
      id: 'mem-seller',
      userId: 'user-seller',
      shopId: 'shop-a',
      role: 'SELLER',
      active: true,
      createdByUserId: 'user-owner',
      createdAt: new Date('2026-01-02'),
      user: { id: 'user-seller', name: 'Shop Seller', email: 'seller@shop.com', active: true, mustChangePassword: false, platformRole: null },
      createdBy: { id: 'user-owner', name: 'Shop Owner', email: 'owner@shop.com', platformRole: null },
      shop: { id: 'shop-a', name: 'Shop A', status: 'ACTIVE' },
    });
  });

  it('denies non-superadmin users access to member management', async () => {
    const endpoints: Array<[string, string, any?]> = [
      ['GET', '/api/admin/shops/shop-a/members'],
      ['POST', '/api/admin/shops/shop-a/members', { userId: 'user-seller', role: 'SELLER' }],
      ['PATCH', '/api/admin/shops/shop-a/members/mem-seller', { active: false }],
      ['DELETE', '/api/admin/shops/shop-a/members/mem-seller', {}],
    ];
    for (const [method, url, payload] of endpoints) {
      const response = await app.inject({
        method: method as any,
        url,
        headers: headers(ownerToken),
        payload,
      });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
    }
  });

  it('lets a superadmin register a new OWNER and SELLER', async () => {
    state.memberCreates.length = 0;
    state.auditCreates.length = 0;

    const asOwner = await app.inject({
      method: 'POST',
      url: '/api/admin/shops/shop-a/members/register',
      headers: headers(adminToken),
      payload: { name: 'Reg Owner', email: 'regowner@shop.com', phone: '0911000001', password: 'TempPass123', role: 'OWNER' },
    });
    expect(asOwner.statusCode).toBe(201);
    expect(asOwner.json().member.role).toBe('OWNER');
    expect(state.memberCreates[0].createdByUserId).toBe('user-admin');
    expect(state.registerCreates.at(-1).phone).toBe('0911000001');

    const asSeller = await app.inject({
      method: 'POST',
      url: '/api/admin/shops/shop-a/members/register',
      headers: headers(adminToken),
      payload: { name: 'Reg Seller', email: 'regseller@shop.com', password: 'TempPass123', role: 'SELLER' },
    });
    expect(asSeller.statusCode).toBe(201);
    expect(asSeller.json().member.role).toBe('SELLER');

    const audits = state.auditCreates.filter((a) => a.action === 'member.registered');
    expect(audits).toHaveLength(2);
    expect(audits[0].metadata.source).toBe('SUPERADMIN');
    expect(audits[0].metadata.toRole).toBe('OWNER');

    // Clean up memberships created by this test.
    for (let i = memberStore.length - 1; i >= 0; i--) {
      if (['user-new'].includes(memberStore[i].userId)) memberStore.splice(i, 1);
    }
  });

  it('rejects duplicate emails, invalid roles, and non-superadmin registration', async () => {
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/admin/shops/shop-a/members/register',
      headers: headers(adminToken),
      payload: { name: 'Dup', email: 'owner@shop.com', password: 'TempPass123', role: 'SELLER' },
    });
    expect(duplicate.statusCode).toBe(409);

    const badRole = await app.inject({
      method: 'POST',
      url: '/api/admin/shops/shop-a/members/register',
      headers: headers(adminToken),
      payload: { name: 'Bad', email: 'bad@shop.com', password: 'TempPass123', role: 'SUPERADMIN' },
    });
    expect(badRole.statusCode).toBe(400);

    const badPhone = await app.inject({
      method: 'POST',
      url: '/api/admin/shops/shop-a/members/register',
      headers: headers(adminToken),
      payload: { name: 'Bad', email: 'badphone@shop.com', phone: '123', password: 'TempPass123', role: 'SELLER' },
    });
    expect(badPhone.statusCode).toBe(400);

    const ownerAttempt = await app.inject({
      method: 'POST',
      url: '/api/admin/shops/shop-a/members/register',
      headers: headers(ownerToken),
      payload: { name: 'Nope', email: 'nope@shop.com', password: 'TempPass123', role: 'SELLER' },
    });
    expect(ownerAttempt.statusCode).toBe(403);
  });

  it('rolls back registration when membership creation fails', async () => {
    state.memberCreateShouldFail = true;
    state.auditCreates.length = 0;
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/admin/shops/shop-a/members/register',
        headers: headers(adminToken),
        payload: { name: 'Rollback', email: 'rollback@shop.com', password: 'TempPass123', role: 'SELLER' },
      });
      expect(response.statusCode).toBe(500);
      expect(state.auditCreates.some((a) => a.action === 'member.registered')).toBe(false);
    } finally {
      state.memberCreateShouldFail = false;
    }
  });

  it('passes search, filter, and pagination params to the user query', async () => {
    state.userFindManyArgs = null;
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/users?page=2&pageSize=5&q=0911&status=archived&verified=unverified',
      headers: headers(adminToken),
    });
    expect(response.statusCode).toBe(200);
    const args = state.userFindManyArgs;
    expect(args.skip).toBe(5);
    expect(args.take).toBe(5);
    // Archived listing: only archived accounts.
    expect(args.where.archivedAt).toEqual({ not: null });
    // Unverified filter: NOT(fully verified OR superadmin-registered).
    expect(Array.isArray(args.where.NOT?.OR)).toBe(true);
    expect(args.where.NOT.OR).toContainEqual({
      emailVerifiedAt: { not: null },
      phone: { not: null },
      phoneVerifiedAt: { not: null },
    });
    expect(args.where.NOT.OR).toContainEqual({ platformRole: 'SUPERADMIN' });
    // Phone search includes the phone field alongside name/email.
    const searchOr = args.where.AND?.[0]?.OR;
    expect(searchOr).toContainEqual({ phone: { contains: '0911', mode: 'insensitive' } });
    expect(searchOr).toContainEqual({ email: { contains: '0911', mode: 'insensitive' } });
  });

  it('excludes archived accounts from the default user listing', async () => {
    state.userFindManyArgs = null;
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/users?status=all',
      headers: headers(adminToken),
    });
    expect(response.statusCode).toBe(200);
    expect(state.userFindManyArgs.where.archivedAt).toBeNull();
    expect(state.userFindManyArgs.where.active).toBeUndefined();
  });

  it('returns a detailed user profile with memberships and activity', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/users/user-seller',
      headers: headers(adminToken),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.user.id).toBe('user-seller');
    expect(body.user.email).toBe('seller@shop.com');
    expect(body.user.phone).toBe('0911000000');
    expect(body.user.archivedAt).toBeNull();
    expect(body.memberships.length).toBeGreaterThanOrEqual(1);
    const membership = body.memberships.find((m: any) => m.shopId === 'shop-a');
    expect(membership.role).toBe('SELLER');
    expect(membership.shop.name).toBe('Shop A');
    expect(membership.shop.status).toBe('ACTIVE');
    expect(Array.isArray(body.activity)).toBe(true);
    expect(JSON.stringify(body)).not.toContain('passwordHash');
    expect(JSON.stringify(body)).not.toContain('refreshToken');
  });

  it('returns 404 for an unknown user detail and 403 for non-superadmins', async () => {
    const missing = await app.inject({
      method: 'GET',
      url: '/api/admin/users/user-nope',
      headers: headers(adminToken),
    });
    expect(missing.statusCode).toBe(404);

    for (const token of [ownerToken, sellerToken]) {
      const denied = await app.inject({
        method: 'GET',
        url: '/api/admin/users/user-seller',
        headers: headers(token),
      });
      expect(denied.statusCode).toBe(403);
    }
  });

  it('archives and restores a user account with audit entries', async () => {
    state.auditCreates.length = 0;
    state.txRefreshRevocations = 0;

    const archive = await app.inject({
      method: 'PATCH',
      url: '/api/admin/users/user-seller/archive',
      headers: headers(adminToken),
      payload: { archived: true },
    });
    expect(archive.statusCode).toBe(200);
    expect(archive.json().user.archivedAt).toBeTruthy();
    expect(state.txRefreshRevocations).toBe(1); // refresh chain killed
    expect(state.auditCreates.some((a) => a.action === 'user.archive')).toBe(true);
    // Archiving must not touch memberships or User.active.
    expect(sellerUser.active).toBe(true);
    expect(memberStore.find((m) => m.id === 'mem-seller')?.active).toBe(true);

    const restore = await app.inject({
      method: 'PATCH',
      url: '/api/admin/users/user-seller/archive',
      headers: headers(adminToken),
      payload: { archived: false },
    });
    expect(restore.statusCode).toBe(200);
    expect(restore.json().user.archivedAt).toBeNull();
    expect(state.auditCreates.some((a) => a.action === 'user.restore')).toBe(true);
  });

  it('blocks self-archiving and non-superadmin archive attempts', async () => {
    const self = await app.inject({
      method: 'PATCH',
      url: '/api/admin/users/user-admin/archive',
      headers: headers(adminToken),
      payload: { archived: true },
    });
    expect(self.statusCode).toBe(400);

    const denied = await app.inject({
      method: 'PATCH',
      url: '/api/admin/users/user-seller/archive',
      headers: headers(ownerToken),
      payload: { archived: true },
    });
    expect(denied.statusCode).toBe(403);
  });

  it('lets a superadmin deactivate another superadmin while one remains', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/admin/users/user-admin2/status',
      headers: headers(adminToken),
      payload: { active: false },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().user.active).toBe(false);
    admin2User.active = true; // restore fixture
    admin2User.archivedAt = null;
  });

  it('denies a pre-issued access token to an archived account with USER_ARCHIVED', async () => {
    // sellerToken was signed in beforeAll — BEFORE archiving — proving the
    // guard reads live DB state, not JWT claims.
    sellerUser.archivedAt = new Date();
    try {
      const denied = await app.inject({
        method: 'GET',
        url: '/api/shops/shop-a',
        headers: headers(sellerToken),
      });
      expect(denied.statusCode).toBe(403);
      expect(denied.json().code).toBe('USER_ARCHIVED');

      // Explicitly permitted endpoints stay reachable.
      const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: headers(sellerToken) });
      expect(me.statusCode).toBe(200);
      expect(me.json().archivedAt).toBeTruthy();

      const logout = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: headers(sellerToken), payload: {} });
      expect([200, 204]).toContain(logout.statusCode);

      // Refresh chain must stay dead for archived accounts.
      state.refreshRecords = [{
        id: 'rt-archived',
        userId: 'user-seller',
        tokenHash: await argon2.hash('rt-archived-token-123'),
        revokedAt: null,
        expiresAt: new Date(Date.now() + 86400000),
        user: { ...sellerUser, active: true, archivedAt: new Date() },
      }];
      state.refreshRevocations = 0;
      const refresh = await app.inject({
        method: 'POST',
        url: '/api/auth/refresh',
        headers: headers(),
        payload: { refreshToken: 'rt-archived-token-123' },
      });
      expect(refresh.statusCode).toBe(401);
      expect(state.refreshRevocations).toBe(1);
    } finally {
      sellerUser.archivedAt = null;
      state.refreshRecords = [];
    }
  });

  it('restores access to a previously archived account', async () => {
    sellerUser.archivedAt = new Date();
    const blocked = await app.inject({
      method: 'GET',
      url: '/api/shops/shop-a',
      headers: headers(sellerToken),
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('USER_ARCHIVED');

    // Simulate the admin restore endpoint clearing archivedAt.
    sellerUser.archivedAt = null;
    const restored = await app.inject({
      method: 'GET',
      url: '/api/shops/shop-a',
      headers: headers(sellerToken),
    });
    expect(restored.statusCode).toBe(200);
  });
});

describe('SUPERADMIN platform directory, reports and announcements', () => {
  beforeAll(async () => {
    app = await buildServer();
    adminToken = app.jwt.sign({ sub: 'user-admin' });
    ownerToken = app.jwt.sign({ sub: 'user-owner' });
    sellerToken = app.jwt.sign({ sub: 'user-seller' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('lists shops with owner info via GET /api/admin/shops', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/admin/shops', headers: headers(adminToken) });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.total).toBeGreaterThanOrEqual(2);
    const shopAResult = body.shops.find((s: any) => s.id === 'shop-a');
    expect(shopAResult.owner?.email).toBe('owner@shop.com');
    expect(shopAResult.memberCount).toBe(2);
  });

  it('rejects non-SUPERADMIN access to /api/admin/shops', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/admin/shops', headers: headers(ownerToken) });
    expect(response.statusCode).toBe(403);
  });

  it('returns platform report buckets via GET /api/admin/reports', async () => {
    state.reportSales = [
      { createdAt: new Date(), totalAmount: 1000, profit: 400 },
      { createdAt: new Date(), totalAmount: 500, profit: 200 },
    ];
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/reports',
      headers: headers(adminToken),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.daily.length).toBeGreaterThan(0);
    expect(body.totals.sales).toBe(2);
    expect(body.totals.revenue).toBe(1500);
    expect(body.topShops[0].shopId).toBe('shop-a');
    state.reportSales = [];
  });

  it('rejects invalid report ranges', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/admin/reports?from=not-a-date',
      headers: headers(adminToken),
    });
    expect(response.statusCode).toBe(400);
  });

  it('lists platform transactions via GET /api/admin/transactions', async () => {
    state.reportSales = [
      {
        id: 'sale-1',
        saleNumber: 'SAL-1',
        status: 'COMPLETED',
        paymentMethod: 'CASH',
        totalAmount: 1000,
        profit: 400,
        createdAt: new Date(),
        shop: { id: 'shop-a', name: 'Shop A', status: 'ACTIVE' },
        seller: { id: 'user-seller', name: 'Shop Seller', email: 'seller@shop.com' },
      },
    ];
    const response = await app.inject({ method: 'GET', url: '/api/admin/transactions', headers: headers(adminToken) });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.transactions).toHaveLength(1);
    expect(body.transactions[0].shop.name).toBe('Shop A');
    expect(body.transactions[0].saleNumber).toBe('SAL-1');
    state.reportSales = [];
  });

  it('creates, lists, updates and deletes announcements', async () => {
    state.announcements = [];

    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/announcements',
      headers: headers(adminToken),
      payload: { title: 'Scheduled maintenance', body: 'Down on Sunday 02:00.', severity: 'WARNING', published: true },
    });
    expect(created.statusCode).toBe(201);
    const announcement = created.json().announcement;
    expect(announcement.published).toBe(true);
    expect(state.auditCreates.some((a: any) => a.action === 'announcement.publish')).toBe(true);

    const list = await app.inject({ method: 'GET', url: '/api/admin/announcements', headers: headers(adminToken) });
    expect(list.statusCode).toBe(200);
    expect(list.json().announcements).toHaveLength(1);

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/admin/announcements/${announcement.id}`,
      headers: headers(adminToken),
      payload: { published: false },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().announcement.published).toBe(false);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/admin/announcements/${announcement.id}`,
      headers: headers(adminToken),
      payload: {},
    });
    expect(removed.statusCode).toBe(200);
    expect(state.announcements).toHaveLength(0);
  });

  it('rejects announcement writes from non-SUPERADMIN', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/announcements',
      headers: headers(sellerToken),
      payload: { title: 'Nope', body: 'Nope' },
    });
    expect(response.statusCode).toBe(403);
  });

  it('includes published announcements in the notification feed', async () => {
    state.announcements = [{
      id: 'ann-feed',
      title: 'Platform notice',
      body: 'Hello',
      severity: 'INFO',
      published: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      createdBy: null,
    }];
    const response = await app.inject({ method: 'GET', url: '/api/admin/notifications', headers: headers(adminToken) });
    expect(response.statusCode).toBe(200);
    expect(response.json().notifications.some((n: any) => n.title === 'Platform notice')).toBe(true);
    state.announcements = [];
  });
});
