import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import crypto from 'node:crypto';
import * as argon2 from 'argon2';
import prisma from '../../lib/prisma.js';
import { phoneUpdateField, normalizePhone } from '../../lib/phone.js';
import { requestOtp, confirmOtp } from '../../lib/otp.js';

const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8),
  shopName: z.string().min(2),
  address: z.string().optional(),
  phone: z.string().optional(),
  currency: z.string().default('ETB'),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(16),
});

const authRoutes: FastifyPluginAsync = async (fastify) => {
  const serializeUser = (user: any) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    emailVerifiedAt: user.emailVerifiedAt ?? null,
    phoneVerifiedAt: user.phoneVerifiedAt ?? null,
    active: user.active,
    archivedAt: user.archivedAt ?? null,
    mustChangePassword: Boolean(user.mustChangePassword),
    platformRole: user.platformRole ?? undefined,
    memberships: user.memberships?.map((membership: any) => ({
      shopId: membership.shopId,
      role: membership.role,
      active: membership.active ?? true,
      shop: membership.shop,
    })) ?? [],
  });

  const createTokenPair = async (userId: string, tx?: any) => {
    const accessToken = fastify.jwt.sign({ sub: userId }, { expiresIn: '15m' });
    const refreshToken = crypto.randomBytes(32).toString('hex');
    const refreshTokenHash = await argon2.hash(refreshToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const prismaClient = tx || prisma;
    await prismaClient.refreshToken.create({
      data: {
        userId,
        tokenHash: refreshTokenHash,
        expiresAt,
      },
    });

    return { accessToken, refreshToken };
  };

  const findValidRefreshToken = async (token: string) => {
    const records = await prisma.refreshToken.findMany({
      where: {
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: true },
    });

    for (const record of records) {
      const valid = await argon2.verify(record.tokenHash, token).catch(() => false);
      if (valid) {
        return record;
      }
    }

    return null;
  };

  fastify.post('/register', {
    schema: {
      tags: ['Auth'],
      summary: 'Register a new shop owner',
      description: 'Create a new user, assign an owner role to a shop, and return access tokens.',
      security: [],
      body: {
        type: 'object',
        required: ['name', 'email', 'password', 'shopName'],
        properties: {
          name: { type: 'string', minLength: 2 },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
          shopName: { type: 'string', minLength: 2 },
          address: { type: 'string' },
          phone: { type: 'string' },
          currency: { type: 'string', default: 'ETB' },
        },
      },
      response: {
        201: { type: 'object', properties: { accessToken: { type: 'string' }, refreshToken: { type: 'string' }, user: { type: 'object', additionalProperties: true } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const payload = registerSchema.parse(request.body);
    const email = payload.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      reply.code(409).send({ error: 'Conflict', message: 'An account with that email already exists.' });
      return;
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const shop = await tx.shop.create({
        data: {
          name: payload.shopName,
          address: payload.address,
          phone: payload.phone,
          currency: payload.currency,
        },
      });

      const user = await tx.user.create({
        data: {
          name: payload.name,
          email,
          passwordHash: await argon2.hash(payload.password),
          memberships: {
            create: [{ shopId: shop.id, role: 'OWNER' }],
          },
        },
        include: {
          memberships: {
            include: { shop: true },
          },
        },
      });

      const tokenPair = await createTokenPair(user.id, tx);
      return { user: serializeUser(user), ...tokenPair };
    });

    reply.code(201).send(result);
  });

  fastify.post('/login', {
    schema: {
      tags: ['Auth'],
      summary: 'Login and issue tokens',
      description: 'Authenticate an existing user and issue access and refresh tokens.',
      security: [],
      body: {
        type: 'object',
        required: ['email', 'password'],
        examples: [{ email: 'admin@example.com', password: 'your-password' }],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
        },
      },
      response: {
        200: { type: 'object', properties: { accessToken: { type: 'string' }, refreshToken: { type: 'string' }, user: { type: 'object', additionalProperties: true } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        403: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const body = loginSchema.parse(request.body);
    const user = await prisma.user.findUnique({
      where: { email: body.email.toLowerCase() },
      include: {
        // ALL memberships — including deactivated ones — so the client can
        // render blocked shops in the selector. Access itself is still
        // enforced per-request by requireShopAccess against active
        // memberships only.
        memberships: {
          include: { shop: true },
        },
      },
    });

    // Suspended accounts may still authenticate so the client can render an
    // account-suspended screen; requireAuth denies every API except /me and
    // logout for them.
    if (!user || !(await argon2.verify(user.passwordHash, body.password))) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Invalid credentials.' });
      return;
    }

    // SUPERADMIN is a platform-level role with no shop memberships; everyone
    // else must belong to at least one active shop.
    if (user.memberships.length === 0 && user.platformRole !== 'SUPERADMIN') {
      reply.code(403).send({ error: 'Forbidden', message: 'Your account has no active shop membership.' });
      return;
    }

    const tokenPair = await createTokenPair(user.id);
    reply.send({ user: serializeUser(user), ...tokenPair });
  });

  fastify.post('/refresh', {
    schema: {
      tags: ['Auth'],
      summary: 'Refresh access token',
      description: 'Exchange a valid refresh token for a new access token pair.',
      security: [],
      body: {
        type: 'object',
        required: ['refreshToken'],
        properties: {
          refreshToken: { type: 'string', minLength: 16 },
        },
      },
      response: {
        200: { type: 'object', properties: { accessToken: { type: 'string' }, refreshToken: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const payload = refreshSchema.parse(request.body);
    const validToken = await findValidRefreshToken(payload.refreshToken);

    if (!validToken) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Refresh token is invalid or expired.' });
      return;
    }

    // Deactivated or archived accounts must not be able to keep an endless
    // refresh chain alive. Revoke every outstanding token for the user, then
    // reject. (Archiving already revokes tokens, but this also covers accounts
    // archived by any other path.)
    const archivedUser = Boolean((validToken.user as any)?.archivedAt);
    if (!(validToken as any).user?.active || archivedUser) {
      await prisma.refreshToken.updateMany({
        where: { userId: validToken.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      reply.code(401).send({ error: 'Unauthorized', message: 'Account is inactive or archived.' });
      return;
    }

    const newPair = await createTokenPair(validToken.userId);
    await prisma.refreshToken.update({
      where: { id: validToken.id },
      data: { revokedAt: new Date() },
    });

    reply.send({ accessToken: newPair.accessToken, refreshToken: newPair.refreshToken });
  });

  fastify.post('/logout', {
    schema: {
      tags: ['Auth'],
      summary: 'Logout current user',
      description: 'Invalidate the refresh token or all active tokens for the authenticated user.',
      body: {
        type: 'object',
        properties: {
          refreshToken: { type: 'string' },
        },
      },
      response: {
        200: { type: 'object', properties: { success: { type: 'boolean' }, message: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    await fastify.requireAuth(request, reply);
    const requestUser = (request as any).user as any;
    if (!requestUser) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
      return;
    }

    const body = request.body as { refreshToken?: string } | undefined;
    const valid = body?.refreshToken
      ? await findValidRefreshToken(body.refreshToken)
      : null;

    if (body?.refreshToken && valid) {
      await prisma.refreshToken.update({
        where: { id: valid.id },
        data: { revokedAt: new Date() },
      });
    } else if (!body?.refreshToken) {
      await prisma.refreshToken.updateMany({
        where: { userId: requestUser.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    reply.send({ success: true, message: 'Logged out successfully.' });
  });

  fastify.get('/me', {
    schema: {
      tags: ['Auth'],
      summary: 'Get current user profile',
      description: 'Returns the authenticated user and active shop memberships.',
      response: {
        200: { type: 'object', additionalProperties: true, properties: { id: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, phone: { type: ['string', 'null'] }, emailVerifiedAt: { type: ['string', 'null'] }, phoneVerifiedAt: { type: ['string', 'null'] }, active: { type: 'boolean' }, mustChangePassword: { type: 'boolean' }, platformRole: { type: 'string' }, memberships: { type: 'array' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        404: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    await fastify.requireAuth(request, reply);
    const requestUser = (request as any).user as any;
    if (!requestUser) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: requestUser.id },
      include: {
        // All memberships, active flag included — the shop selector needs
        // blocked shops visible after re-login.
        memberships: { include: { shop: true } },
      },
    });

    if (!user) {
      reply.code(404).send({ error: 'Not Found', message: 'User not found.' });
      return;
    }

    reply.send(serializeUser(user));
  });

  const changePasswordSchema = z.object({
    currentPassword: z.string().min(8),
    newPassword: z.string().min(8),
  });

  fastify.post('/change-password', {
    schema: {
      tags: ['Auth'],
      summary: 'Change own password',
      description: 'Verifies the current password and sets a new one. Also completes the mandatory first-login password change.',
      body: {
        type: 'object',
        required: ['currentPassword', 'newPassword'],
        properties: {
          currentPassword: { type: 'string', minLength: 8 },
          newPassword: { type: 'string', minLength: 8 },
        },
      },
      response: {
        200: { type: 'object', properties: { success: { type: 'boolean' }, message: { type: 'string' } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    await fastify.requireAuth(request, reply);
    const requestUser = (request as any).user as any;
    if (!requestUser) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
      return;
    }

    const payload = changePasswordSchema.parse(request.body);
    if (payload.newPassword === payload.currentPassword) {
      reply.code(400).send({ error: 'Bad Request', message: 'New password must be different from the current password.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: requestUser.id } });
    if (!user) {
      reply.code(401).send({ error: 'Unauthorized', message: 'User not found.' });
      return;
    }

    if (!(await argon2.verify(user.passwordHash, payload.currentPassword))) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Current password is incorrect.' });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await argon2.hash(payload.newPassword),
        mustChangePassword: false,
      },
    });

    reply.send({ success: true, message: 'Password updated successfully.' });
  });

  const profileSchema = z.object({
    name: z.string().min(2).optional(),
    email: z.string().email().optional(),
    phone: phoneUpdateField,
  });

  fastify.patch('/profile', {
    schema: {
      tags: ['Auth'],
      summary: 'Update own profile',
      description: 'Updates the authenticated user\'s name and/or email. Role, shop membership, and account status cannot be changed here.',
      body: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 2 },
          email: { type: 'string', format: 'email' },
          phone: { type: 'string' },
        },
      },
      response: {
        200: { type: 'object', properties: { user: { type: 'object', additionalProperties: true } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        409: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    await fastify.requireAuth(request, reply);
    const requestUser = (request as any).user as any;
    if (!requestUser) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
      return;
    }

    const payload = profileSchema.parse(request.body);
    const current = await prisma.user.findUnique({ where: { id: requestUser.id } });
    if (!current) {
      reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
      return;
    }
    const data: { name?: string; email?: string; phone?: string | null; emailVerifiedAt?: Date | null; phoneVerifiedAt?: Date | null } = {};
    if (payload.name !== undefined) data.name = payload.name;
    if (payload.email !== undefined) {
      const email = payload.email.toLowerCase();
      data.email = email;
      if (email !== current.email) data.emailVerifiedAt = null;
    }
    if (payload.phone !== undefined) {
      const phone = normalizePhone(payload.phone);
      data.phone = phone;
      if (phone !== current.phone) data.phoneVerifiedAt = null;
    }

    if (data.email) {
      const conflict = await prisma.user.findFirst({
        where: { email: data.email, NOT: { id: requestUser.id } },
      });
      if (conflict) {
        reply.code(409).send({ error: 'Conflict', message: 'An account with that email already exists.' });
        return;
      }
    }

    const user = await prisma.user.update({
      where: { id: requestUser.id },
      data,
      include: { memberships: { where: { active: true }, include: { shop: true } } },
    });

    reply.send({ user: serializeUser(user) });
  });

  const confirmSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

  const verificationRoutes: Record<'EMAIL' | 'PHONE', { request: string; confirm: string; field: 'email' | 'phone'; verifiedField: 'emailVerifiedAt' | 'phoneVerifiedAt' }> = {
    EMAIL: { request: '/verification/email/request', confirm: '/verification/email/confirm', field: 'email', verifiedField: 'emailVerifiedAt' },
    PHONE: { request: '/verification/phone/request', confirm: '/verification/phone/confirm', field: 'phone', verifiedField: 'phoneVerifiedAt' },
  };

  for (const [type, routes] of Object.entries(verificationRoutes) as [ 'EMAIL' | 'PHONE', (typeof verificationRoutes)['EMAIL'] ][]) {
    fastify.post(routes.request, {
      schema: {
        tags: ['Auth'],
        summary: `Request ${type.toLowerCase()} verification code`,
        response: {
          200: { type: 'object', properties: { success: { type: 'boolean' }, message: { type: 'string' } } },
          400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
          401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
          429: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
          500: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        },
      },
    }, async (request, reply) => {
      await fastify.requireAuth(request, reply);
      const requestUser = (request as any).user as any;
      if (!requestUser) {
        reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
        return;
      }
      const user = await prisma.user.findUnique({ where: { id: requestUser.id } });
      if (!user) {
        reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
        return;
      }
      const destination = user[routes.field];
      if (!destination) {
        reply.code(400).send({ error: 'Bad Request', message: `${type === 'EMAIL' ? 'Email' : 'Phone number'} is not set on this account.` });
        return;
      }
      try {
        await requestOtp(user.id, type, destination);
      } catch (err: any) {
        const isRate = /wait|Too many/.test(err.message);
        reply.code(isRate ? 429 : 500).send({ error: isRate ? 'Too Many Requests' : 'Internal Server Error', message: err.message });
        return;
      }
      reply.send({ success: true, message: `Verification code sent to your ${type === 'EMAIL' ? 'email' : 'phone number'}.` });
    });

    fastify.post(routes.confirm, {
      schema: {
        tags: ['Auth'],
        summary: `Confirm ${type.toLowerCase()} verification code`,
        body: {
          type: 'object',
          required: ['code'],
          properties: { code: { type: 'string', pattern: '^\\d{6}$' } },
        },
        response: {
          200: { type: 'object', properties: { success: { type: 'boolean' }, user: { type: 'object', additionalProperties: true } } },
          400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
          401: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
          429: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
        },
      },
    }, async (request, reply) => {
      await fastify.requireAuth(request, reply);
      const requestUser = (request as any).user as any;
      if (!requestUser) {
        reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
        return;
      }
      const payload = confirmSchema.parse(request.body);
      const user = await prisma.user.findUnique({ where: { id: requestUser.id } });
      if (!user) {
        reply.code(401).send({ error: 'Unauthorized', message: 'Authentication required.' });
        return;
      }
      try {
        await confirmOtp(user.id, type, payload.code, user[routes.field]);
      } catch (err: any) {
        const isRate = /Too many/.test(err.message);
        reply.code(isRate ? 429 : 400).send({ error: isRate ? 'Too Many Requests' : 'Bad Request', message: err.message });
        return;
      }
      const updated = await prisma.user.update({
        where: { id: user.id },
        data: { [routes.verifiedField]: new Date() },
        include: { memberships: { where: { active: true }, include: { shop: true } } },
      });
      reply.send({ success: true, user: serializeUser(updated) });
    });
  }
};

export default authRoutes;
