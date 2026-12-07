import Fastify from 'fastify';
import { ZodError } from 'zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import jwt from '@fastify/jwt';
import authRoutes from './modules/auth/auth.routes.js';
import shopsRoutes from './modules/shops/shops.routes.js';
import productsRoutes from './modules/products/products.routes.js';
import categoriesRoutes from './modules/categories/categories.routes.js';
import itemsRoutes from './modules/items/items.routes.js';
import salesRoutes from './modules/sales/sales.routes.js';
import returnsRoutes from './modules/returns/returns.routes.js';
import expensesRoutes from './modules/expenses/expenses.routes.js';
import reportsRoutes from './modules/reports/reports.routes.js';
import sellerReportsRoutes from './modules/reports/sellerReports.routes.js';
import syncRoutes from './modules/sync/sync.routes.js';
import teamRoutes from './modules/team/team.routes.js';
import adminRoutes from './modules/admin/admin.routes.js';
import { env } from './config/env.js';
import prisma from './lib/prisma.js';
import { registerSwagger } from './config/swagger.js';

type AuthUser = {
  id: string;
  name: string;
  email: string;
  memberships?: Array<{
    shopId: string;
    role: 'OWNER' | 'SELLER';
    active: boolean;
    shop?: any;
  }>;
  currentShopId?: string;
  currentShopRole?: 'OWNER' | 'SELLER';
  mustChangePassword?: boolean;
  platformRole?: 'SUPERADMIN';
};

declare module 'fastify' {
  interface FastifyInstance {
    requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireShopAccess: (shopId: string) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireShopRole: (shopId: string, roles: Array<'OWNER' | 'SELLER'>) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireSuperAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

const getRequestUser = (request: FastifyRequest) => (request as any).user as AuthUser | undefined;

// Auth guards must throw (not reply.send) so route handlers stop executing.
// The global error handler converts statusCode into the proper HTTP response.
const httpError = (statusCode: number, message: string, code?: string) =>
  Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });

export async function buildServer() {
  const app = Fastify({
    logger: env.NODE_ENV === 'development',
  });

  await app.register(jwt, { secret: env.JWT_SECRET });
  app.decorate('prisma', prisma);

  app.decorate('requireAuth', async (request: FastifyRequest, _reply: FastifyReply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw httpError(401, 'A bearer token is required.');
    }

    try {
      const token = authHeader.replace('Bearer ', '');
      const decoded = await app.jwt.verify<{ sub: string }>(token);
      const user = await prisma.user.findUnique({
        where: { id: decoded.sub },
        include: {
          memberships: {
            where: { active: true },
            include: { shop: true },
          },
        },
      });

      if (!user) {
        throw new Error('inactive-user');
      }

      const mustChangePassword = Boolean((user as any).mustChangePassword);
      const suspended = !user.active;
      const archived = Boolean((user as any).archivedAt);

      (request as any).user = {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone ?? null,
        active: user.active,
        emailVerifiedAt: user.emailVerifiedAt ?? null,
        phoneVerifiedAt: user.phoneVerifiedAt ?? null,
        mustChangePassword,
        archivedAt: (user as any).archivedAt ?? null,
        platformRole: (user as any).platformRole ?? undefined,
        memberships: user.memberships.map((membership: any) => ({
          shopId: membership.shopId,
          role: membership.role,
          active: membership.active,
          shop: membership.shop,
        })),
      };

      // Suspended accounts keep only session-read and logout reachable so the
      // client can render an account-suspended screen. Everything else —
      // shops, products, sales, profile, verification — is denied, regardless
      // of shop membership or token freshness.
      if (suspended) {
        const path = request.url.split('?')[0];
        const allowed = path === '/api/auth/me' || path === '/api/auth/logout';
        if (!allowed) {
          throw httpError(403, 'Your account has been suspended.', 'USER_SUSPENDED');
        }
        return;
      }

      // Archived accounts are denied exactly like suspended ones but with a
      // distinct code so clients can explain the difference.
      if (archived) {
        const path = request.url.split('?')[0];
        const allowed = path === '/api/auth/me' || path === '/api/auth/logout';
        if (!allowed) {
          throw httpError(403, 'Your account has been archived.', 'USER_ARCHIVED');
        }
        return;
      }

      // Accounts created by an owner with a one-time password must change it
      // before they can use any protected endpoint. Only the endpoints needed
      // to complete the change (plus profile read/logout) stay reachable.
      if (mustChangePassword) {
        const path = request.url.split('?')[0];
        const allowed =
          path === '/api/auth/me' ||
          path === '/api/auth/logout' ||
          path === '/api/auth/change-password' ||
          path === '/api/auth/profile' ||
          path.startsWith('/api/auth/verification/');
        if (!allowed) {
          throw httpError(403, 'You must change your temporary password before continuing.');
        }
      }

      // Mandatory contact verification: every role must verify BOTH email and
      // phone (a saved phone number is required before it can be verified).
      // Only the endpoints needed to complete verification stay reachable.
      const verified =
        Boolean(user.emailVerifiedAt) && Boolean(user.phone) && Boolean(user.phoneVerifiedAt);
      if (!verified) {
        const path = request.url.split('?')[0];
        const allowed =
          path === '/api/auth/me' ||
          path === '/api/auth/logout' ||
          path === '/api/auth/change-password' ||
          path === '/api/auth/profile' ||
          path.startsWith('/api/auth/verification/');
        if (!allowed) {
          throw httpError(403, 'Email and phone verification is required before continuing.');
        }
      }
    } catch (error) {
      if ((error as { statusCode?: number })?.statusCode) throw error;
      throw httpError(401, 'Invalid or expired token.');
    }
  });

  app.decorate('requireShopAccess', (shopId: string) => async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!shopId) {
      throw httpError(400, 'shopId is required.');
    }

    await app.requireAuth(request, _reply);
    const requestUser = getRequestUser(request);
    if (!requestUser) {
      throw httpError(401, 'Authentication required.');
    }

    const membership = requestUser.memberships?.find((item: any) => item.shopId === shopId);
    if (!membership) {
      throw httpError(403, 'You do not have access to this shop.', 'SHOP_ACCESS_DENIED');
    }

    if ((membership as any).shop?.status === 'SUSPENDED') {
      throw httpError(403, 'This shop has been suspended.', 'SHOP_SUSPENDED');
    }

    (request as any).user = {
      ...requestUser,
      currentShopId: shopId,
      currentShopRole: membership.role,
    };
  });

  app.decorate('requireShopRole', (shopId: string, roles: Array<'OWNER' | 'SELLER'>) => async (request: FastifyRequest, _reply: FastifyReply) => {
    await app.requireShopAccess(shopId)(request, _reply);
    const requestUser = getRequestUser(request);
    if (!requestUser) {
      throw httpError(401, 'Authentication required.');
    }

    const membership = requestUser.memberships?.find((item: any) => item.shopId === shopId);
    if (!membership || !roles.includes(membership.role)) {
      throw httpError(403, 'Insufficient permissions for this action.');
    }
  });

  app.decorate('requireSuperAdmin', async (request: FastifyRequest, _reply: FastifyReply) => {
    await app.requireAuth(request, _reply);
    const requestUser = getRequestUser(request);
    if (requestUser?.platformRole !== 'SUPERADMIN') {
      throw httpError(403, 'Superadmin access required.');
    }
  });

  await registerSwagger(app);

  // Global error handler (must be set before registering routes so encapsulated
  // route contexts inherit it)
  app.setErrorHandler((error, request, reply) => {
    const errorMessage = error instanceof Error && error.message ? error.message : 'Internal Server Error';
    const statusCode = (error as { statusCode?: unknown })?.statusCode;

    if (error instanceof ZodError) {
      const issue = error.issues[0];
      reply.code(400).send({
        error: 'Bad Request',
        message: issue ? `${issue.path.join('.') || 'field'}: ${issue.message}` : 'Invalid request data.',
      });
    } else if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
      const label = statusCode === 401 ? 'Unauthorized' : statusCode === 403 ? 'Forbidden' : statusCode === 404 ? 'Not Found' : 'Bad Request';
      const code = (error as { code?: string }).code;
      reply.code(statusCode).send({ error: label, message: errorMessage, ...(code ? { code } : {}) });
    } else if (errorMessage.startsWith('Unauthorized')) {
      reply.code(401).send({ error: 'Unauthorized', message: errorMessage.replace('Unauthorized: ', '') });
    } else if (errorMessage.startsWith('Forbidden')) {
      reply.code(403).send({ error: 'Forbidden', message: errorMessage.replace('Forbidden: ', '') });
    } else if (errorMessage.startsWith('Bad Request')) {
      reply.code(400).send({ error: 'Bad Request', message: errorMessage.replace('Bad Request: ', '') });
    } else {
      app.log.error({ err: error, url: request.url }, 'Unhandled server error');
      reply.code(500).send({
        error: 'Internal Server Error',
        message: env.NODE_ENV === 'production' ? 'Something went wrong.' : errorMessage,
      });
    }
  });

  app.get('/health', {
    schema: {
      tags: ['Health'],
      summary: 'Health check',
      description: 'Returns backend status for deployment and monitoring checks.',
      security: [],
      response: {
        200: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            status: { type: 'string' },
            environment: { type: 'string' },
          },
        },
      },
    },
  }, async () => ({ ok: true, status: 'healthy', environment: env.NODE_ENV }));

  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(shopsRoutes, { prefix: '/api' });
  await app.register(productsRoutes, { prefix: '/api' });
  await app.register(categoriesRoutes, { prefix: '/api' });
  await app.register(itemsRoutes, { prefix: '/api' });
  await app.register(salesRoutes, { prefix: '/api' });
  await app.register(returnsRoutes, { prefix: '/api' });
  await app.register(expensesRoutes, { prefix: '/api' });
  await app.register(reportsRoutes, { prefix: '/api' });
  await app.register(sellerReportsRoutes, { prefix: '/api' });
  await app.register(syncRoutes, { prefix: '/api' });
  await app.register(teamRoutes, { prefix: '/api' });
  await app.register(adminRoutes, { prefix: '/api' });

  return app;
}

export default buildServer;
