import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import prisma from '../../lib/prisma.js';

const expenseSchema = z.object({
  shopId: z.string().min(1),
  category: z.string().min(1),
  description: z.string().min(3),
  amount: z.number().positive(),
  expenseDate: z.string().datetime().optional(),
});

const expensesRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/expenses', {
    schema: {
      tags: ['Expenses'],
      summary: 'List expenses',
      description: 'Returns expense records for the selected shop.',
      querystring: {
        type: 'object',
        required: ['shopId'],
        properties: { shopId: { type: 'string' } },
      },
      response: {
        200: { type: 'object', properties: { expenses: { type: 'array' } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const shopId = (request.query as any)?.shopId as string | undefined;
    if (!shopId) {
      reply.code(400).send({ error: 'Bad Request', message: 'shopId is required.' });
      return;
    }

    await fastify.requireShopRole(shopId, ['OWNER'])(request, reply);
    const expenses = await prisma.expense.findMany({
      where: { shopId },
      orderBy: { expenseDate: 'desc' },
    });

    reply.send({ expenses });
  });

  fastify.post('/expenses', {
    schema: {
      tags: ['Expenses'],
      summary: 'Create an expense',
      description: 'Records a cost for the selected shop.',
      body: {
        type: 'object',
        required: ['shopId', 'category', 'description', 'amount'],
        properties: {
          shopId: { type: 'string' },
          category: { type: 'string' },
          description: { type: 'string' },
          amount: { type: 'number' },
          expenseDate: { type: 'string', format: 'date-time' },
        },
      },
      response: {
        201: { type: 'object', properties: { expense: { type: 'object', additionalProperties: true } } },
        400: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, code: { type: 'string' } } },
      },
    },
  }, async (request, reply) => {
    const payload = expenseSchema.parse(request.body);
    await fastify.requireShopRole(payload.shopId, ['OWNER'])(request, reply);

    const expense = await prisma.expense.create({
      data: {
        shopId: payload.shopId,
        category: payload.category,
        description: payload.description,
        amount: payload.amount,
        expenseDate: payload.expenseDate ? new Date(payload.expenseDate) : new Date(),
      },
    });

    reply.code(201).send({ expense });
  });
};

export default expensesRoutes;
