import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';
import * as argon2 from 'argon2';

const state = vi.hoisted(() => ({
  sellerCreates: [] as any[],
  membershipUpdates: [] as any[],
  userUpdates: [] as any[],
  refreshTokenCreates: 0,
  memberCreates: [] as any[],
  memberDeletes: [] as any[],
  auditCreates: [] as any[],
  memberCreateShouldFail: false,
}));

// Mutable fixtures so tests can simulate state changes (e.g. password change).
const sellerMembership = {
  id: 'mem-1',
  userId: 'user-seller',
  shopId: 'shop-1',
  role: 'SELLER',
  active: true,
  createdAt: new Date('2026-01-01'),
  user: null as any,
};

const ownerUser = {
  id: 'user-owner',
  name: 'Shop Owner',
  email: 'owner@shop.com',
  active: true,
  phone: '0911000000',
  emailVerifiedAt: new Date('2026-01-01'),
  phoneVerifiedAt: new Date('2026-01-01'),
  mustChangePassword: false,
  passwordHash: '',
  memberships: [
    {
      shopId: 'shop-1',
      role: 'OWNER',
      active: true,
      shop: { id: 'shop-1', name: 'Shop', currency: 'ETB' },
    },
  ],
};

const sellerUser = {
  id: 'user-seller',
  name: 'New Seller',
  email: 'seller@shop.com',
  active: true,
  phone: '0911000000',
  emailVerifiedAt: new Date('2026-01-01'),
  phoneVerifiedAt: new Date('2026-01-01'),
  mustChangePassword: true,
  passwordHash: '',
  memberships: [
    {
      shopId: 'shop-1',
      role: 'SELLER',
      active: true,
      shop: { id: 'shop-1', name: 'Shop', currency: 'ETB' },
    },
    // Multi-shop membership: deactivating the seller in shop-1 must leave
    // this membership — and the user account — untouched.
    {
      shopId: 'shop-2',
      role: 'SELLER',
      active: true,
      shop: { id: 'shop-2', name: 'Shop Two', currency: 'ETB' },
    },
  ],
};

const inactiveSellerUser = {
  ...sellerUser,
  id: 'user-inactive',
  email: 'inactive@shop.com',
  active: false,
};

// Registered user who is NOT a member of shop-1 — eligible to be added.
const candidateUser = {
  id: 'user-candidate',
  name: 'Candidate User',
  email: 'candidate@other.com',
  active: true,
  mustChangePassword: false,
  platformRole: null,
  passwordHash: '',
  memberships: [
    { shopId: 'shop-2', role: 'SELLER', active: true, shop: { id: 'shop-2', name: 'Other Shop' } },
  ],
};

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
  passwordHash: '',
  memberships: [],
};

const allUsers: Record<string, any> = {
  'user-owner': ownerUser,
  'user-seller': sellerUser,
  'user-inactive': inactiveSellerUser,
  'user-candidate': candidateUser,
  'user-admin': superadminUser,
};

// Mirrors Prisma's memberships include: callers that pass
// `where: { active: true }` (requireAuth, change-password, profile) get only
// active memberships; /auth/login and /auth/me request ALL memberships so
// the client can render blocked shops in the selector.
const applyMemberships = (user: any, include?: any) => {
  const memberships = user.memberships ?? [];
  const activeOnly = include?.memberships?.where?.active === true;
  return {
    ...user,
    memberships: (activeOnly ? memberships.filter((m: any) => m.active) : memberships).map(
      (m: any) => ({ ...m, shop: m.shop }),
    ),
  };
};

vi.mock('../src/lib/prisma.js', () => {
  const tx = {
    user: {
      create: vi.fn(async ({ data }: any) => {
        state.sellerCreates.push(data);
        return { id: 'user-created', ...data };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        state.userUpdates.push({ where, data });
        return {};
      }),
    },
    userShopAccess: {
      findFirst: vi.fn(async () => sellerMembership),
      create: vi.fn(async ({ data }: any) => {
        if (state.memberCreateShouldFail) throw new Error('membership create failed');
        state.memberCreates.push(data);
        return { id: 'mem-new', ...data, active: true, createdAt: new Date() };
      }),
      delete: vi.fn(async ({ where }: any) => {
        state.memberDeletes.push(where);
        return {};
      }),
      update: vi.fn(async ({ where, data }: any) => {
        state.membershipUpdates.push({ where, data });
        return sellerMembership;
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        state.auditCreates.push(data);
        return { id: 'audit-1', ...data };
      }),
    },
  };

  return {
    default: {
      user: {
        findUnique: vi.fn(async ({ where, include }: any) => {
          if (where?.email) {
            const emailNeedle = String(where.email).toLowerCase();
            const found = Object.values(allUsers).find((u) => u.email === emailNeedle);
            return found ? applyMemberships(found, include) : null;
          }
          const found = allUsers[where?.id];
          return found ? applyMemberships(found, include) : null;
        }),
        findFirst: vi.fn(async ({ where }: any = {}) => {
          if (where?.email) {
            const found = Object.values(allUsers).find((u) => u.email === where.email);
            return found ?? null;
          }
          return null;
        }),
        findMany: vi.fn(async ({ where, include }: any = {}) => {
          const q = (where?.OR?.[0]?.name?.contains ?? where?.OR?.[1]?.email?.contains ?? '').toLowerCase();
          const shopId = include?.memberships?.where?.shopId;
          return Object.values(allUsers)
            .filter((u: any) => u.platformRole !== 'SUPERADMIN')
            .filter((u: any) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
            .slice(0, include ? 20 : undefined)
            .map((u: any) => ({
              ...u,
              memberships: (u.memberships ?? []).filter((m: any) => !shopId || m.shopId === shopId),
            }));
        }),
        update: vi.fn(async ({ where, data }: any) => {
          state.userUpdates.push({ where, data });
          const user = allUsers[where.id];
          if (user) Object.assign(user, data);
          return user;
        }),
      },
      userShopAccess: {
        findMany: vi.fn(async () => [
          {
            ...sellerMembership,
            user: {
              id: sellerUser.id,
              name: sellerUser.name,
              email: sellerUser.email,
              active: sellerUser.active,
              mustChangePassword: sellerUser.mustChangePassword,
              createdAt: sellerMembership.createdAt,
            },
          },
        ]),
        findUnique: vi.fn(async ({ where }: any) => {
          if (where?.userId_shopId) {
            return where.userId_shopId.userId === sellerMembership.userId
              ? { ...sellerMembership, user: { id: sellerUser.id, active: sellerUser.active } }
              : null;
          }
          if (where?.id === sellerMembership.id) {
            return { ...sellerMembership, user: { id: sellerUser.id, name: sellerUser.name, email: sellerUser.email, active: sellerUser.active } };
          }
          return null;
        }),
        update: vi.fn(async ({ where, data }: any) => {
          state.membershipUpdates.push({ where, data });
          Object.assign(sellerMembership, data);
          return sellerMembership;
        }),
      },
      shop: {
        findUnique: vi.fn(async () => ({ id: 'shop-1', name: 'Shop', currency: 'ETB' })),
      },
      refreshToken: {
        create: vi.fn(async () => {
          state.refreshTokenCreates += 1;
          return {};
        }),
        findMany: vi.fn(async () => []),
        update: vi.fn(async () => ({})),
        updateMany: vi.fn(async () => ({})),
      },
      $transaction: vi.fn(async (cb: any) => cb(tx)),
    },
  };
});

import { buildServer } from '../src/app.js';

let app: Awaited<ReturnType<typeof buildServer>>;
let ownerToken: string;
let sellerToken: string;
let inactiveToken: string;

const headers = (token?: string) => ({
  ...(token ? { authorization: `Bearer ${token}` } : {}),
  'content-type': 'application/json',
});

describe('Seller account management, first login, and shop isolation', () => {
  beforeAll(async () => {
    app = await buildServer();
    ownerUser.passwordHash = await argon2.hash('OwnerPass123');
    sellerUser.passwordHash = await argon2.hash('InitPass123');
    inactiveSellerUser.passwordHash = await argon2.hash('InitPass123');
    ownerToken = app.jwt.sign({ sub: 'user-owner' });
    sellerToken = app.jwt.sign({ sub: 'user-seller' });
    inactiveToken = app.jwt.sign({ sub: 'user-inactive' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('lets an owner create a seller in their own shop with a one-time password', async () => {
    state.sellerCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/sellers',
      headers: headers(ownerToken),
      payload: { name: 'New Seller', email: 'newperson@shop.com', password: 'InitPass123' },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.member.role).toBe('SELLER');
    expect(body.member.mustChangePassword).toBe(true);
    expect(JSON.stringify(body)).not.toContain('passwordHash');

    const created = state.sellerCreates[0];
    expect(created.mustChangePassword).toBe(true);
    expect(created.memberships.create[0].role).toBe('SELLER');
    expect(created.memberships.create[0].shopId).toBe('shop-1');
    expect(created.passwordHash).not.toBe('InitPass123');
    expect(await argon2.verify(created.passwordHash, 'InitPass123')).toBe(true);
  });

  it('rejects seller attempts to create another seller', async () => {
    state.sellerCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/sellers',
      headers: headers(sellerToken),
      payload: { name: 'Another', email: 'another@shop.com', password: 'Password123' },
    });

    expect(response.statusCode).toBe(403);
    expect(state.sellerCreates).toHaveLength(0);
  });

  it('rejects owner seller creation in a shop they do not belong to', async () => {
    state.sellerCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-other/sellers',
      headers: headers(ownerToken),
      payload: { name: 'Sneaky', email: 'sneaky@shop.com', password: 'Password123' },
    });

    expect(response.statusCode).toBe(403);
    expect(state.sellerCreates).toHaveLength(0);
  });

  it('rejects duplicate seller emails', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/sellers',
      headers: headers(ownerToken),
      payload: { name: 'Dup', email: 'seller@shop.com', password: 'Password123' },
    });

    expect(response.statusCode).toBe(409);
  });

  it('lets a seller log in with the initial password and flags mustChangePassword', async () => {
    sellerUser.mustChangePassword = true;

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: headers(),
      payload: { email: 'seller@shop.com', password: 'InitPass123' },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.user.mustChangePassword).toBe(true);
    expect(body.user.memberships[0].role).toBe('SELLER');
    expect(body.user.memberships[0].shopId).toBe('shop-1');
    expect(JSON.stringify(body)).not.toContain('passwordHash');
  });

  it('blocks a first-login seller from protected endpoints until the password is changed', async () => {
    sellerUser.mustChangePassword = true;

    const allowed = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: headers(sellerToken),
    });
    expect(allowed.statusCode).toBe(200);

    const blocked = await app.inject({
      method: 'GET',
      url: '/api/products?shopId=shop-1',
      headers: headers(sellerToken),
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().message).toMatch(/change your temporary password/i);

    const blockedTeam = await app.inject({
      method: 'GET',
      url: '/api/shops/shop-1/team',
      headers: headers(sellerToken),
    });
    expect(blockedTeam.statusCode).toBe(403);
  });

  it('lets the seller change their own password and clears the flag', async () => {
    sellerUser.mustChangePassword = true;
    state.userUpdates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: headers(sellerToken),
      payload: { currentPassword: 'InitPass123', newPassword: 'NewPass456' },
    });

    expect(response.statusCode).toBe(200);
    const update = state.userUpdates.find((u) => u.where.id === 'user-seller');
    expect(update).toBeTruthy();
    expect(update.data.mustChangePassword).toBe(false);
    expect(update.data.passwordHash).not.toBe('NewPass456');
    expect(await argon2.verify(update.data.passwordHash, 'NewPass456')).toBe(true);
    expect(sellerUser.mustChangePassword).toBe(false);
  });

  it('rejects a wrong current password', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: headers(sellerToken),
      payload: { currentPassword: 'WrongPass99', newPassword: 'NewPass456' },
    });

    expect(response.statusCode).toBe(401);
  });

  it('unblocks protected endpoints after the password change', async () => {
    sellerUser.mustChangePassword = false;

    const response = await app.inject({
      method: 'GET',
      url: '/api/returns/eligible-items?shopId=shop-1',
      headers: headers(sellerToken),
    });

    // 200 or a handler-level response — anything except the password gate 403
    expect(response.statusCode).not.toBe(403);
  });

  it('does not let sellers change role, shop, or account status via profile update', async () => {
    state.userUpdates.length = 0;

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(sellerToken),
      payload: {
        name: 'Seller Renamed',
        role: 'OWNER',
        shopId: 'shop-other',
        active: true,
        memberships: [{ shopId: 'shop-other', role: 'OWNER' }],
      },
    });

    expect(response.statusCode).toBe(200);
    const update = state.userUpdates.find((u) => u.where.id === 'user-seller');
    expect(update.data.name).toBe('Seller Renamed');
    expect(update.data).not.toHaveProperty('role');
    expect(update.data).not.toHaveProperty('shopId');
    expect(update.data).not.toHaveProperty('active');
    expect(update.data).not.toHaveProperty('memberships');
    expect(update.data).not.toHaveProperty('passwordHash');
  });

  it('keeps seller profile updates scoped to the caller (no userId parameter exists)', async () => {
    state.userUpdates.length = 0;

    await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(sellerToken),
      payload: { name: 'Only Me', userId: 'user-owner' },
    });

    const update = state.userUpdates.find((u) => u.where.id === 'user-seller');
    expect(update).toBeTruthy();
    expect(state.userUpdates.every((u) => u.where.id === 'user-seller')).toBe(true);
  });

  it('denies sellers access to another shop by tampering with shopId', async () => {
    sellerUser.mustChangePassword = false;

    const response = await app.inject({
      method: 'GET',
      url: '/api/products?shopId=shop-other',
      headers: headers(sellerToken),
    });

    expect(response.statusCode).toBe(403);
  });

  it('denies sellers owner-only APIs even with a valid token', async () => {
    sellerUser.mustChangePassword = false;

    const endpoints: Array<[string, string, any?]> = [
      ['GET', '/api/reports/dashboard?shopId=shop-1'],
      ['GET', '/api/reports/profit?shopId=shop-1'],
      ['GET', '/api/items?shopId=shop-1'],
      ['GET', '/api/expenses?shopId=shop-1'],
      ['GET', '/api/sales?shopId=shop-1'],
      ['GET', '/api/shops/shop-1/team'],
      ['POST', '/api/products', { shopId: 'shop-1', name: 'Widget', defaultSellingPrice: 10 }],
      ['POST', '/api/categories', { shopId: 'shop-1', name: 'Cat' }],
      ['POST', '/api/shops/shop-1/sellers', { name: 'XX', email: 'x@x.com', password: 'Password123' }],
    ];

    for (const [method, url, payload] of endpoints) {
      const response = await app.inject({
        method: method as any,
        url,
        headers: headers(sellerToken),
        payload,
      });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
    }
  });

  it('lets owners list team members without password hashes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/shops/shop-1/team',
      headers: headers(ownerToken),
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.members.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toContain('passwordHash');
    expect(body.members[0]).toHaveProperty('role');
  });

  it('lets owners activate and deactivate seller memberships', async () => {
    state.membershipUpdates.length = 0;
    state.userUpdates.length = 0;

    const deactivate = await app.inject({
      method: 'PATCH',
      url: '/api/shops/shop-1/team/user-seller',
      headers: headers(ownerToken),
      payload: { active: false },
    });
    expect(deactivate.statusCode).toBe(200);
    expect(state.membershipUpdates.some((u) => u.data.active === false)).toBe(true);
    // Membership deactivation must NOT touch User.active — that flag belongs
    // exclusively to account-level suspension.
    expect(state.userUpdates.some((u) => u.data.active !== undefined)).toBe(false);
    expect(sellerUser.active).toBe(true);

    const reactivate = await app.inject({
      method: 'PATCH',
      url: '/api/shops/shop-1/team/user-seller',
      headers: headers(ownerToken),
      payload: { active: true },
    });
    expect(reactivate.statusCode).toBe(200);
    expect(sellerMembership.active).toBe(true);
    expect(sellerUser.active).toBe(true);
    expect(sellerUser.memberships[1].active).toBe(true);
  });

  it('keeps a multi-shop seller\'s account and other memberships active after shop-level deactivation', async () => {
    state.membershipUpdates.length = 0;
    state.userUpdates.length = 0;
    sellerUser.mustChangePassword = false;
    // Earlier tests rotate the password hash — reset it for the login check.
    sellerUser.passwordHash = await argon2.hash('InitPass123');

    const deactivate = await app.inject({
      method: 'PATCH',
      url: '/api/shops/shop-1/team/user-seller',
      headers: headers(ownerToken),
      payload: { active: false },
    });
    expect(deactivate.statusCode).toBe(200);

    // Only the shop-1 membership record changed; User.active untouched.
    expect(state.membershipUpdates).toHaveLength(1);
    expect(state.membershipUpdates[0].where.id).toBe('mem-1');
    expect(state.membershipUpdates[0].data).toEqual({ active: false });
    expect(state.userUpdates.some((u) => u.data.active !== undefined)).toBe(false);
    expect(sellerUser.active).toBe(true);

    // Mirror the membership state into the user fixture (the mock tracks the
    // membership record separately) so authz sees the deactivation.
    sellerUser.memberships[0].active = false;

    // The seller can still log in — account suspension was not triggered.
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: headers(),
      payload: { email: 'seller@shop.com', password: 'InitPass123' },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().user.active).toBe(true);

    // Login returns ALL memberships — the deactivated shop-1 membership is
    // present with active:false so the client can render it as blocked.
    const loginMemberships = login.json().user.memberships;
    expect(loginMemberships).toHaveLength(2);
    expect(loginMemberships.find((m: any) => m.shopId === 'shop-1').active).toBe(false);
    expect(loginMemberships.find((m: any) => m.shopId === 'shop-2').active).toBe(true);

    // /me behaves the same way for session restores.
    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: headers(sellerToken),
    });
    expect(me.statusCode).toBe(200);
    const meMemberships = me.json().memberships;
    expect(meMemberships).toHaveLength(2);
    expect(meMemberships.find((m: any) => m.shopId === 'shop-1').active).toBe(false);
    expect(meMemberships.find((m: any) => m.shopId === 'shop-2').active).toBe(true);

    // Shop-1 access is denied (membership inactive), Shop-2 still works.
    const shop1 = await app.inject({
      method: 'GET',
      url: '/api/shops/shop-1',
      headers: headers(sellerToken),
    });
    expect(shop1.statusCode).toBe(403);
    expect(shop1.json().code).toBe('SHOP_ACCESS_DENIED');

    const shop2 = await app.inject({
      method: 'GET',
      url: '/api/shops/shop-2',
      headers: headers(sellerToken),
    });
    expect(shop2.statusCode).toBe(200);

    // Restore fixture state for subsequent tests.
    sellerUser.memberships[0].active = true;
    sellerMembership.active = true;
    await app.inject({
      method: 'PATCH',
      url: '/api/shops/shop-1/team/user-seller',
      headers: headers(ownerToken),
      payload: { active: true },
    });
  });

  it('prevents owners from modifying non-seller members through the team endpoint', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/shops/shop-1/team/user-owner',
      headers: headers(ownerToken),
      payload: { active: false },
    });

    expect(response.statusCode).toBe(404);
  });

  it('rejects inactive sellers on protected endpoints while allowing session read', async () => {
    inactiveSellerUser.active = false;

    // Suspended accounts may authenticate so the client can show the
    // account-suspended screen; requireAuth then denies every API except
    // /me and logout.
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: headers(),
      payload: { email: 'inactive@shop.com', password: 'InitPass123' },
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().user.active).toBe(false);

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: headers(inactiveToken),
    });
    expect(me.statusCode).toBe(200);

    const api = await app.inject({
      method: 'GET',
      url: '/api/returns/eligible-items?shopId=shop-1',
      headers: headers(inactiveToken),
    });
    expect(api.statusCode).toBe(403);
    expect(api.json().code).toBe('USER_SUSPENDED');
  });

  it('keeps existing owner login working', async () => {
    ownerUser.mustChangePassword = false;

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: headers(),
      payload: { email: 'owner@shop.com', password: 'OwnerPass123' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().user.memberships[0].role).toBe('OWNER');
    expect(response.json().user.mustChangePassword).toBe(false);
  });

  it('requires authentication for team endpoints', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/shops/shop-1/team',
      headers: headers(),
    });

    expect(response.statusCode).toBe(401);
  });

  it('lets an owner search registered users as member candidates', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/shops/shop-1/member-candidates?q=candidate',
      headers: headers(ownerToken),
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    const candidate = body.candidates.find((c: any) => c.id === 'user-candidate');
    expect(candidate).toBeTruthy();
    expect(candidate.existingMembership).toBeNull();
    // SUPERADMIN accounts are never candidates.
    expect(body.candidates.every((c: any) => c.id !== 'user-admin')).toBe(true);
  });

  it('lets an owner add an existing user as a SELLER with audit logging', async () => {
    state.memberCreates.length = 0;
    state.auditCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/members',
      headers: headers(ownerToken),
      payload: { userId: 'user-candidate' },
    });

    expect(response.statusCode).toBe(201);
    expect(response.json().member.role).toBe('SELLER');
    expect(state.memberCreates[0].role).toBe('SELLER');
    expect(state.memberCreates[0].createdByUserId).toBe('user-owner');
    expect(state.auditCreates.some((a) => a.action === 'member.added')).toBe(true);
  });

  it('rejects duplicate memberships for the same user and shop', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/members',
      headers: headers(ownerToken),
      payload: { userId: 'user-seller' },
    });

    expect(response.statusCode).toBe(409);
  });

  it('rejects owners adding SUPERADMIN accounts or managing other shops', async () => {
    const superadmin = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/members',
      headers: headers(ownerToken),
      payload: { userId: 'user-admin' },
    });
    expect(superadmin.statusCode).toBe(403);

    const otherShop = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-other/members',
      headers: headers(ownerToken),
      payload: { userId: 'user-candidate' },
    });
    expect(otherShop.statusCode).toBe(403);

    const sellerAttempt = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/members',
      headers: headers(sellerToken),
      payload: { userId: 'user-candidate' },
    });
    expect(sellerAttempt.statusCode).toBe(403);
  });

  it('lets an owner remove a seller membership without deleting the account', async () => {
    state.memberDeletes.length = 0;
    state.auditCreates.length = 0;

    const response = await app.inject({
      method: 'DELETE',
      url: '/api/shops/shop-1/team/user-seller',
      headers: headers(ownerToken),
      payload: {},
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().removed).toBe(true);
    expect(state.memberDeletes[0].id).toBe(sellerMembership.id);
    expect(state.auditCreates.some((a) => a.action === 'member.removed')).toBe(true);
    expect(allUsers['user-seller']).toBeTruthy();
  });

  it('prevents owners from removing owner memberships', async () => {
    const response = await app.inject({
      method: 'DELETE',
      url: '/api/shops/shop-1/team/user-owner',
      headers: headers(ownerToken),
      payload: {},
    });

    expect(response.statusCode).toBe(404);
  });

  it('denies sellers access to member-candidate search and member endpoints', async () => {
    sellerUser.mustChangePassword = false;

    const search = await app.inject({
      method: 'GET',
      url: '/api/shops/shop-1/member-candidates?q=test',
      headers: headers(sellerToken),
    });
    expect(search.statusCode).toBe(403);

    const add = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/members',
      headers: headers(sellerToken),
      payload: { userId: 'user-candidate' },
    });
    expect(add.statusCode).toBe(403);

    const remove = await app.inject({
      method: 'DELETE',
      url: '/api/shops/shop-1/team/user-candidate',
      headers: headers(sellerToken),
      payload: {},
    });
    expect(remove.statusCode).toBe(403);
  });

  it('lets an owner register a new SELLER account in one transaction', async () => {
    state.sellerCreates.length = 0;
    state.memberCreates.length = 0;
    state.auditCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/members/register',
      headers: headers(ownerToken),
      payload: { name: 'Brand New', email: 'brandnew@shop.com', password: 'TempPass123' },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.member.role).toBe('SELLER');
    expect(body.member.mustChangePassword).toBe(true);
    expect(JSON.stringify(body)).not.toContain('passwordHash');

    const createdUser = state.sellerCreates[0];
    expect(createdUser.mustChangePassword).toBe(true);
    expect(createdUser.email).toBe('brandnew@shop.com');
    expect(createdUser.passwordHash).not.toBe('TempPass123');
    expect(await argon2.verify(createdUser.passwordHash, 'TempPass123')).toBe(true);

    expect(state.memberCreates[0].role).toBe('SELLER');
    expect(state.memberCreates[0].createdByUserId).toBe('user-owner');
    const audit = state.auditCreates.find((a) => a.action === 'member.registered');
    expect(audit).toBeTruthy();
    expect(audit.metadata.source).toBe('OWNER');
    expect(audit.metadata.toRole).toBe('SELLER');
  });

  it('rejects registering a duplicate email and points to Add Existing User', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/members/register',
      headers: headers(ownerToken),
      payload: { name: 'Dup', email: 'seller@shop.com', password: 'TempPass123' },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().message).toMatch(/Add Existing User/i);
  });

  it('rejects seller and cross-shop registration attempts', async () => {
    sellerUser.mustChangePassword = false;

    const sellerAttempt = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/members/register',
      headers: headers(sellerToken),
      payload: { name: 'Nope', email: 'nope@shop.com', password: 'TempPass123' },
    });
    expect(sellerAttempt.statusCode).toBe(403);

    const otherShop = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-other/members/register',
      headers: headers(ownerToken),
      payload: { name: 'Nope', email: 'nope2@shop.com', password: 'TempPass123' },
    });
    expect(otherShop.statusCode).toBe(403);
  });

  it('rolls back registration when membership creation fails', async () => {
    state.memberCreateShouldFail = true;
    state.auditCreates.length = 0;
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/shops/shop-1/members/register',
        headers: headers(ownerToken),
        payload: { name: 'Rollback', email: 'rollback@shop.com', password: 'TempPass123' },
      });
      expect(response.statusCode).toBe(500);
      expect(state.auditCreates.some((a) => a.action === 'member.registered')).toBe(false);
    } finally {
      state.memberCreateShouldFail = false;
    }
  });

  it('lets an owner register a seller with a valid Ethiopian phone number', async () => {
    state.sellerCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/shops/shop-1/members/register',
      headers: headers(ownerToken),
      payload: { name: 'Phone User', email: 'phoneuser@shop.com', phone: '  +251911234567 ', password: 'TempPass123' },
    });

    expect(response.statusCode).toBe(201);
    expect(state.sellerCreates[0].phone).toBe('+251911234567');
    expect(response.json().member.phone).toBe('+251911234567');
  });

  it('rejects invalid phone formats during registration', async () => {
    for (const phone of ['12345', '+1 555 0100', '0912', 'abc']) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/shops/shop-1/members/register',
        headers: headers(ownerToken),
        payload: { name: 'Bad Phone', email: `bad${phone.length}@shop.com`, phone, password: 'TempPass123' },
      });
      expect(response.statusCode, `phone=${phone}`).toBe(400);
    }
  });

  it('lets a user update, clear, and validate their own phone number', async () => {
    state.userUpdates.length = 0;

    const set = await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(sellerToken),
      payload: { phone: '0912345678' },
    });
    expect(set.statusCode).toBe(200);
    expect(set.json().user.phone).toBe('0912345678');
    expect(state.userUpdates.at(-1).data.phone).toBe('0912345678');

    const invalid = await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(sellerToken),
      payload: { phone: 'not-a-phone' },
    });
    expect(invalid.statusCode).toBe(400);

    const clear = await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(sellerToken),
      payload: { phone: '' },
    });
    expect(clear.statusCode).toBe(200);
    expect(clear.json().user.phone).toBeNull();
    expect(state.userUpdates.at(-1).data.phone).toBeNull();
  });

  it('keeps profile phone updates scoped to the caller', async () => {
    state.userUpdates.length = 0;

    await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(sellerToken),
      payload: { phone: '0711000000', userId: 'user-owner' },
    });

    expect(state.userUpdates.every((u) => u.where.id === 'user-seller')).toBe(true);
  });
});
