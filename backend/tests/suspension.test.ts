import { describe, expect, it, beforeAll, afterAll, beforeEach, vi } from 'vitest';

const state = vi.hoisted(() => ({
  shops: {} as Record<string, any>,
}));

const makeUser = (id: string, email: string, active: boolean, memberships: any[]) => ({
  id,
  name: `User ${id}`,
  email,
  phone: '+251911111111',
  active,
  mustChangePassword: false,
  passwordHash: '',
  platformRole: null as string | null,
  emailVerifiedAt: new Date(),
  phoneVerifiedAt: new Date(),
  memberships,
});

const membership = (shopId: string, role: string, shopStatus: string) => ({
  shopId,
  role,
  active: true,
  shop: { id: shopId, name: `Shop ${shopId}`, currency: 'ETB', status: shopStatus },
});

const users: Record<string, any> = {
  // Active user: OWNER of shop-a, SELLER of shop-b, SELLER of suspended shop-c.
  'user-multi': makeUser('user-multi', 'multi@example.com', true, [
    membership('shop-a', 'OWNER', 'ACTIVE'),
    membership('shop-b', 'SELLER', 'ACTIVE'),
    membership('shop-c', 'SELLER', 'SUSPENDED'),
  ]),
  // Suspended user with an active membership in shop-a.
  'user-suspended': makeUser('user-suspended', 'suspended@example.com', false, [
    membership('shop-a', 'SELLER', 'ACTIVE'),
    membership('shop-b', 'SELLER', 'ACTIVE'),
  ]),
  // Active user whose only membership is a suspended shop.
  'user-only-suspended': makeUser('user-only-suspended', 'onlysuspended@example.com', true, [
    membership('shop-c', 'OWNER', 'SUSPENDED'),
  ]),
};

vi.mock('../src/lib/prisma.js', () => {
  const db = {
    user: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where?.email) {
          return Object.values(users).find((u) => u.email === String(where.email).toLowerCase()) ?? null;
        }
        return users[where?.id] ?? null;
      }),
    },
    shop: {
      findUnique: vi.fn(async ({ where }: any) => state.shops[where?.id] ?? null),
      findMany: vi.fn(async () => Object.values(state.shops)),
    },
    userShopAccess: {
      findMany: vi.fn(async ({ where }: any = {}) => {
        const user = users[where?.userId];
        if (!user) return [];
        return (user.memberships ?? [])
          .filter((m: any) => where?.active === undefined || m.active === where.active)
          .map((m: any) => ({ ...m }));
      }),
    },
    refreshToken: {
      findMany: vi.fn(async () => []),
      updateMany: vi.fn(async () => ({ count: 0 })),
      update: vi.fn(async () => ({})),
      create: vi.fn(async () => ({})),
    },
    $transaction: vi.fn(async (cb: any) => cb(db)),
  };
  return { default: db, prisma: db };
});

import { buildServer } from '../src/app.js';

let app: Awaited<ReturnType<typeof buildServer>>;
let tokenMulti: string;
let tokenSuspended: string;
let tokenOnlySuspended: string;

const headers = (token: string) => ({
  authorization: `Bearer ${token}`,
  'content-type': 'application/json',
});

const getShop = (token: string, shopId: string) =>
  app.inject({ method: 'GET', url: `/api/shops/${shopId}`, headers: headers(token) });

describe('Shop and user suspension', () => {
  beforeAll(async () => {
    app = await buildServer();
    tokenMulti = app.jwt.sign({ sub: 'user-multi' });
    tokenSuspended = app.jwt.sign({ sub: 'user-suspended' });
    tokenOnlySuspended = app.jwt.sign({ sub: 'user-only-suspended' });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    state.shops = {
      'shop-a': { id: 'shop-a', name: 'Shop A', currency: 'ETB', status: 'ACTIVE' },
      'shop-b': { id: 'shop-b', name: 'Shop B', currency: 'ETB', status: 'ACTIVE' },
      'shop-c': { id: 'shop-c', name: 'Shop C', currency: 'ETB', status: 'SUSPENDED' },
    };
    // Keep fixture shop statuses in sync with the membership snapshots.
    users['user-multi'].memberships = [
      membership('shop-a', 'OWNER', state.shops['shop-a'].status),
      membership('shop-b', 'SELLER', state.shops['shop-b'].status),
      membership('shop-c', 'SELLER', state.shops['shop-c'].status),
    ];
    users['user-suspended'].memberships = [
      membership('shop-a', 'SELLER', state.shops['shop-a'].status),
      membership('shop-b', 'SELLER', state.shops['shop-b'].status),
    ];
    users['user-suspended'].active = false;
    users['user-only-suspended'].memberships = [
      membership('shop-c', 'OWNER', state.shops['shop-c'].status),
    ];
  });

  it('allows an active user into an active shop', async () => {
    const res = await getShop(tokenMulti, 'shop-a');
    expect(res.statusCode, res.body).toBe(200);
    expect(JSON.parse(res.body).currentRole).toBe('OWNER');
  });

  it('denies access to a suspended shop with SHOP_SUSPENDED', async () => {
    const res = await getShop(tokenMulti, 'shop-c');
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).code).toBe('SHOP_SUSPENDED');
  });

  it('lets an active user enter two active shops', async () => {
    expect((await getShop(tokenMulti, 'shop-a')).statusCode).toBe(200);
    expect((await getShop(tokenMulti, 'shop-b')).statusCode).toBe(200);
  });

  it('allows the active shop while denying the suspended one', async () => {
    expect((await getShop(tokenMulti, 'shop-b')).statusCode).toBe(200);
    expect((await getShop(tokenMulti, 'shop-c')).statusCode).toBe(403);
  });

  it('keeps suspended shops visible in the shop list with status', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(tokenMulti) });
    expect(res.statusCode).toBe(200);
    const shops = JSON.parse(res.body).shops;
    const suspended = shops.find((s: any) => s.id === 'shop-c');
    expect(suspended).toBeDefined();
    expect(suspended.status).toBe('SUSPENDED');
    expect(suspended.role).toBe('SELLER');
  });

  it('resolves the membership role per shop', async () => {
    const resA = await getShop(tokenMulti, 'shop-a');
    const resB = await getShop(tokenMulti, 'shop-b');
    expect(JSON.parse(resA.body).currentRole).toBe('OWNER');
    expect(JSON.parse(resB.body).currentRole).toBe('SELLER');
  });

  it('denies a suspended user access to an active shop', async () => {
    const res = await getShop(tokenSuspended, 'shop-a');
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).code).toBe('USER_SUSPENDED');
  });

  it('denies a suspended user access to every shop', async () => {
    for (const shopId of ['shop-a', 'shop-b', 'shop-c']) {
      const res = await getShop(tokenSuspended, shopId);
      expect(res.statusCode).toBe(403);
      expect(JSON.parse(res.body).code).toBe('USER_SUSPENDED');
    }
  });

  it('still allows a suspended user to read their own profile', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/me', headers: headers(tokenSuspended) });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).active).toBe(false);
  });

  it('does not let a suspended user reach other APIs', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(tokenSuspended) });
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).code).toBe('USER_SUSPENDED');
  });

  it('keeps other members working when a user is suspended', async () => {
    users['user-suspended'].active = false;
    expect((await getShop(tokenMulti, 'shop-a')).statusCode).toBe(200);
    expect(state.shops['shop-a'].status).toBe('ACTIVE');
  });

  it('keeps users active when their shop is suspended', async () => {
    state.shops['shop-c'].status = 'SUSPENDED';
    users['user-multi'].memberships[2].shop.status = 'SUSPENDED';
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: headers(tokenMulti) });
    expect(me.statusCode).toBe(200);
    expect(JSON.parse(me.body).active).toBe(true);
    // Other shops remain accessible.
    expect((await getShop(tokenMulti, 'shop-a')).statusCode).toBe(200);
    expect((await getShop(tokenMulti, 'shop-b')).statusCode).toBe(200);
  });

  it('restores access when a shop is reactivated', async () => {
    state.shops['shop-c'].status = 'ACTIVE';
    users['user-multi'].memberships[2].shop.status = 'ACTIVE';
    const res = await getShop(tokenMulti, 'shop-c');
    expect(res.statusCode, res.body).toBe(200);
    expect(JSON.parse(res.body).currentRole).toBe('SELLER');
  });

  it('restores access when a user is reactivated', async () => {
    users['user-suspended'].active = true;
    const res = await getShop(tokenSuspended, 'shop-a');
    expect(res.statusCode, res.body).toBe(200);
    expect(JSON.parse(res.body).currentRole).toBe('SELLER');
  });

  it('lists a suspended shop even when it is the user\'s only membership', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(tokenOnlySuspended) });
    expect(res.statusCode).toBe(200);
    const shops = JSON.parse(res.body).shops;
    expect(shops).toHaveLength(1);
    expect(shops[0].id).toBe('shop-c');
    expect(shops[0].status).toBe('SUSPENDED');
    expect(shops[0].role).toBe('OWNER');
    // Entry is still denied.
    expect((await getShop(tokenOnlySuspended, 'shop-c')).statusCode).toBe(403);
  });

  it('excludes inactive memberships from the shop list', async () => {
    const user = users['user-multi'];
    const saved = user.memberships;
    user.memberships = saved.map((m: any) =>
      m.shopId === 'shop-b' ? { ...m, active: false } : m,
    );
    try {
      const res = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(tokenMulti) });
      expect(res.statusCode).toBe(200);
      const ids = JSON.parse(res.body).shops.map((s: any) => s.id);
      expect(ids).toContain('shop-a');
      expect(ids).toContain('shop-c');
      expect(ids).not.toContain('shop-b');
    } finally {
      user.memberships = saved;
    }
  });

  it('denies access when the membership itself is inactive', async () => {
    const user = users['user-multi'];
    const saved = user.memberships;
    user.memberships = saved.filter((m: any) => m.shopId !== 'shop-b');
    try {
      const res = await getShop(tokenMulti, 'shop-b');
      expect(res.statusCode).toBe(403);
      expect(JSON.parse(res.body).code).toBe('SHOP_ACCESS_DENIED');
    } finally {
      user.memberships = saved;
    }
  });
});
