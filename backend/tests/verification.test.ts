import { describe, expect, it, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import * as argon2 from 'argon2';

const state = vi.hoisted(() => ({
  codes: [] as any[],
  userUpdates: [] as any[],
}));

const userA = {
  id: 'user-a',
  name: 'User A',
  email: 'a@example.com',
  phone: '+251911111111' as string | null,
  active: true,
  mustChangePassword: false,
  passwordHash: '',
  platformRole: null as string | null,
  emailVerifiedAt: null as Date | null,
  phoneVerifiedAt: null as Date | null,
  memberships: [],
};

const userB = {
  id: 'user-b',
  name: 'User B',
  email: 'b@example.com',
  phone: null as string | null,
  active: true,
  mustChangePassword: false,
  passwordHash: '',
  emailVerifiedAt: null as Date | null,
  phoneVerifiedAt: null as Date | null,
  memberships: [],
};

const allUsers: Record<string, any> = { 'user-a': userA, 'user-b': userB };

vi.mock('../src/lib/prisma.js', () => {
  const matches = (rec: any, where: any = {}) =>
    Object.entries(where).every(([k, v]) => (v === null ? rec[k] == null : rec[k] === v));

  const codeOps = {
    findFirst: vi.fn(async ({ where }: any = {}) => {
      const found = state.codes
        .filter((c) => matches(c, where))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return found[0] ? { ...found[0] } : null;
    }),
    create: vi.fn(async ({ data }: any) => {
      const rec = {
        id: `vc-${state.codes.length + 1}`,
        attemptCount: 0,
        usedAt: null,
        createdAt: new Date(),
        ...data,
      };
      state.codes.push(rec);
      return { ...rec };
    }),
    update: vi.fn(async ({ where, data }: any) => {
      const rec = state.codes.find((c) => c.id === where.id);
      if (!rec) throw new Error('not found');
      for (const [k, v] of Object.entries(data)) {
        if (v && typeof v === 'object' && 'increment' in (v as any)) {
          rec[k] = (rec[k] ?? 0) + (v as any).increment;
        } else {
          rec[k] = v;
        }
      }
      return { ...rec };
    }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      const hit = state.codes.filter((c) => matches(c, where));
      for (const rec of hit) Object.assign(rec, data);
      return { count: hit.length };
    }),
  };

  const db = {
    user: {
      findUnique: vi.fn(async ({ where }: any) => {
        const found = where?.email
          ? Object.values(allUsers).find((u) => u.email === String(where.email).toLowerCase())
          : allUsers[where?.id];
        return found ?? null;
      }),
      findFirst: vi.fn(async ({ where }: any = {}) => {
        if (where?.email) {
          const excludeId = where.NOT?.id;
          return (
            Object.values(allUsers).find(
              (u) => u.email === where.email && u.id !== excludeId,
            ) ?? null
          );
        }
        return null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        state.userUpdates.push({ where, data });
        const user = allUsers[where.id];
        if (user) Object.assign(user, data);
        return { ...user, memberships: user.memberships ?? [] };
      }),
    },
    verificationCode: codeOps,
    userShopAccess: {
      findMany: vi.fn(async () => []),
    },
    shop: {
      findMany: vi.fn(async () => []),
    },
    $transaction: vi.fn(async (cb: any) => cb({ verificationCode: codeOps })),
  };

  return { default: db, prisma: db };
});

import { buildServer } from '../src/app.js';
import { _resetOtpRateLimits, deliverOtp } from '../src/lib/otp.js';
import { env } from '../src/config/env.js';

let app: Awaited<ReturnType<typeof buildServer>>;
let tokenA: string;
let tokenB: string;
let consoleSpy: ReturnType<typeof vi.spyOn>;

const headers = (token?: string) => ({
  ...(token ? { authorization: `Bearer ${token}` } : {}),
  'content-type': 'application/json',
});

const lastOtp = (): string => {
  const logs = consoleSpy.mock.calls.map((c) => c.join(' ')).join('\n');
  const matchesFound = [...logs.matchAll(/OTP: (\d{6})/g)];
  return matchesFound[matchesFound.length - 1][1];
};

const wrongOtp = (): string => {
  const otp = lastOtp();
  return String((parseInt(otp, 10) + 1) % 1_000_000).padStart(6, '0');
};

describe('Email and phone OTP verification', () => {
  beforeAll(async () => {
    app = await buildServer();
    tokenA = app.jwt.sign({ sub: 'user-a' });
    tokenB = app.jwt.sign({ sub: 'user-b' });
    consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterAll(async () => {
    consoleSpy.mockRestore();
    await app.close();
  });

  beforeEach(() => {
    state.codes.length = 0;
    state.userUpdates.length = 0;
    userA.email = 'a@example.com';
    userA.phone = '+251911111111';
    userA.emailVerifiedAt = null;
    userA.phoneVerifiedAt = null;
    userA.platformRole = null;
    userB.phone = null;
    userB.emailVerifiedAt = null;
    userB.phoneVerifiedAt = null;
    _resetOtpRateLimits();
    consoleSpy.mockClear();
  });

  it('requires authentication', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it('requests an email OTP and stores only a hash', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/request',
      headers: headers(tokenA),
      payload: {},
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(state.codes).toHaveLength(1);
    const rec = state.codes[0];
    expect(rec.type).toBe('EMAIL');
    expect(rec.destination).toBe('a@example.com');
    expect(rec.codeHash).not.toMatch(/^\d{6}$/);
    const otp = lastOtp();
    expect(await argon2.verify(rec.codeHash, otp)).toBe(true);
    expect(res.body).not.toContain(otp);
  });

  it('requests a phone OTP', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/phone/request',
      headers: headers(tokenA),
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    expect(state.codes[0].type).toBe('PHONE');
    expect(state.codes[0].destination).toBe('+251911111111');
  });

  it('rejects phone OTP when no phone is saved', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/phone/request',
      headers: headers(tokenB),
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('verifies a correct email OTP', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', headers: headers(tokenA), payload: {} });
    const otp = lastOtp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/confirm',
      headers: headers(tokenA),
      payload: { code: otp },
    });
    expect(res.statusCode).toBe(200);
    expect(userA.emailVerifiedAt).toBeInstanceOf(Date);
    expect(state.codes[0].usedAt).toBeInstanceOf(Date);
    expect(res.json().user.emailVerifiedAt).toBeTruthy();

    // /me must expose the verification timestamps and phone — the frontend
    // AuthContext hydrates from this endpoint after every confirmation.
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: headers(tokenA) });
    expect(me.statusCode).toBe(200);
    expect(me.json().emailVerifiedAt).toBeTruthy();
    expect(me.json().phone).toBe('+251911111111');
    expect(me.json().phoneVerifiedAt).toBeNull();
  });

  it('verifies a correct phone OTP', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/verification/phone/request', headers: headers(tokenA), payload: {} });
    const otp = lastOtp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/phone/confirm',
      headers: headers(tokenA),
      payload: { code: otp },
    });
    expect(res.statusCode).toBe(200);
    expect(userA.phoneVerifiedAt).toBeInstanceOf(Date);
  });

  it('rejects an incorrect OTP and counts attempts', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', headers: headers(tokenA), payload: {} });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/confirm',
      headers: headers(tokenA),
      payload: { code: wrongOtp() },
    });
    expect(res.statusCode).toBe(400);
    expect(state.codes[0].attemptCount).toBe(1);
    expect(userA.emailVerifiedAt).toBeNull();
  });

  it('expires OTPs after 5 minutes', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', headers: headers(tokenA), payload: {} });
    state.codes[0].expiresAt = new Date(Date.now() - 1000);
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/confirm',
      headers: headers(tokenA),
      payload: { code: lastOtp() },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/expired/i);
  });

  it('exhausts after 5 incorrect attempts', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', headers: headers(tokenA), payload: {} });
    const bad = wrongOtp();
    for (let i = 0; i < 5; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/auth/verification/email/confirm',
        headers: headers(tokenA),
        payload: { code: bad },
      });
    }
    expect(state.codes[0].attemptCount).toBe(5);
    _resetOtpRateLimits();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/confirm',
      headers: headers(tokenA),
      payload: { code: bad },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects reuse of a used OTP', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', headers: headers(tokenA), payload: {} });
    const otp = lastOtp();
    await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/confirm',
      headers: headers(tokenA),
      payload: { code: otp },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/confirm',
      headers: headers(tokenA),
      payload: { code: otp },
    });
    expect(res.statusCode).toBe(400);
  });

  it('enforces the 60-second resend cooldown', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', headers: headers(tokenA), payload: {} });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/request',
      headers: headers(tokenA),
      payload: {},
    });
    expect(res.statusCode).toBe(429);
  });

  it('a new OTP invalidates the previous one', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', headers: headers(tokenA), payload: {} });
    const firstOtp = lastOtp();
    state.codes[0].createdAt = new Date(Date.now() - 61_000);
    await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', headers: headers(tokenA), payload: {} });
    expect(state.codes[0].usedAt).toBeInstanceOf(Date);
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/confirm',
      headers: headers(tokenA),
      payload: { code: firstOtp },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects confirmation after the email changed', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', headers: headers(tokenA), payload: {} });
    const otp = lastOtp();
    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(tokenA),
      payload: { email: 'new@example.com' },
    });
    expect(patch.statusCode).toBe(200);
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/confirm',
      headers: headers(tokenA),
      payload: { code: otp },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/changed/i);
  });

  it('scopes verification to the authenticated user', async () => {
    await app.inject({ method: 'POST', url: '/api/auth/verification/email/request', headers: headers(tokenA), payload: {} });
    const otp = lastOtp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/confirm',
      headers: headers(tokenB),
      payload: { code: otp },
    });
    expect(res.statusCode).toBe(400);
    expect(userA.emailVerifiedAt).toBeNull();
    expect(userB.emailVerifiedAt).toBeNull();
  });

  it('changing email resets only email verification', async () => {
    userA.phoneVerifiedAt = new Date();
    await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(tokenA),
      payload: { email: 'changed@example.com' },
    });
    const last = state.userUpdates[state.userUpdates.length - 1].data;
    expect(last.emailVerifiedAt).toBeNull();
    expect('phoneVerifiedAt' in last).toBe(false);
    expect(userA.email).toBe('changed@example.com');
  });

  it('changing phone resets only phone verification', async () => {
    userA.emailVerifiedAt = new Date();
    await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(tokenA),
      payload: { phone: '0911223344' },
    });
    const last = state.userUpdates[state.userUpdates.length - 1].data;
    expect(last.phoneVerifiedAt).toBeNull();
    expect('emailVerifiedAt' in last).toBe(false);
  });

  it('changing name preserves both verification statuses', async () => {
    userA.emailVerifiedAt = new Date();
    userA.phoneVerifiedAt = new Date();
    await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(tokenA),
      payload: { name: 'Renamed User' },
    });
    const last = state.userUpdates[state.userUpdates.length - 1].data;
    expect('emailVerifiedAt' in last).toBe(false);
    expect('phoneVerifiedAt' in last).toBe(false);
    expect(userA.emailVerifiedAt).toBeInstanceOf(Date);
    expect(userA.phoneVerifiedAt).toBeInstanceOf(Date);
  });

  it('clearing phone resets phone verification', async () => {
    userA.phoneVerifiedAt = new Date();
    await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(tokenA),
      payload: { phone: '' },
    });
    const last = state.userUpdates[state.userUpdates.length - 1].data;
    expect(last.phone).toBeNull();
    expect(last.phoneVerifiedAt).toBeNull();
  });

  it('unchanged email preserves verification status', async () => {
    userA.emailVerifiedAt = new Date();
    await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(tokenA),
      payload: { email: 'a@example.com' },
    });
    const last = state.userUpdates[state.userUpdates.length - 1].data;
    expect('emailVerifiedAt' in last).toBe(false);
  });

  it('blocks protected APIs while email is unverified', async () => {
    userA.phoneVerifiedAt = new Date();
    const res = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(tokenA) });
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toMatch(/verification/i);
  });

  it('blocks protected APIs while phone is unverified', async () => {
    userA.emailVerifiedAt = new Date();
    const res = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(tokenA) });
    expect(res.statusCode).toBe(403);
  });

  it('blocks protected APIs when phone is missing entirely', async () => {
    userA.emailVerifiedAt = new Date();
    userA.phoneVerifiedAt = new Date();
    userA.phone = null;
    const res = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(tokenA) });
    expect(res.statusCode).toBe(403);
  });

  it('allows protected APIs once both contacts are verified', async () => {
    userA.emailVerifiedAt = new Date();
    userA.phoneVerifiedAt = new Date();
    const res = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(tokenA) });
    expect(res.statusCode).toBe(200);
  });

  it('keeps OTP and profile endpoints reachable while unverified', async () => {
    const otpReq = await app.inject({
      method: 'POST',
      url: '/api/auth/verification/email/request',
      headers: headers(tokenA),
      payload: {},
    });
    expect(otpReq.statusCode).toBe(200);
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: headers(tokenA) });
    expect(me.statusCode).toBe(200);
    const profile = await app.inject({
      method: 'PATCH',
      url: '/api/auth/profile',
      headers: headers(tokenA),
      payload: { phone: '0911223344' },
    });
    expect(profile.statusCode).toBe(200);
    expect(profile.json().user.phone).toBe('0911223344');
  });

  it('applies the verification gate to SUPERADMIN accounts too', async () => {
    userA.platformRole = 'SUPERADMIN';
    try {
      const blocked = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(tokenA) });
      expect(blocked.statusCode).toBe(403);
      userA.emailVerifiedAt = new Date();
      userA.phoneVerifiedAt = new Date();
      const allowed = await app.inject({ method: 'GET', url: '/api/shops', headers: headers(tokenA) });
      expect(allowed.statusCode).toBe(200);
    } finally {
      userA.platformRole = null;
    }
  });

  it('rejects console OTP delivery in production', async () => {
    const prevEnv = env.NODE_ENV;
    const prevMode = env.OTP_DELIVERY_MODE;
    (env as any).NODE_ENV = 'production';
    (env as any).OTP_DELIVERY_MODE = 'console';
    try {
      await expect(deliverOtp('EMAIL', 'a@example.com', '123456')).rejects.toThrow(/production/i);
    } finally {
      (env as any).NODE_ENV = prevEnv;
      (env as any).OTP_DELIVERY_MODE = prevMode;
    }
  });
});
