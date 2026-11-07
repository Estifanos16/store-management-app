import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';

const state = vi.hoisted(() => ({
  itemFindManyCalls: 0,
  returnFindManyCalls: 0,
  soldItems: [] as any[],
  returnRows: [] as any[],
}));

const ownerUser = {
  id: 'user-1',
  name: 'Owner',
  email: 'owner@shop.com',
  active: true,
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
  id: 'user-2',
  name: 'Seller',
  email: 'seller@shop.com',
  active: true,
  memberships: [
    {
      shopId: 'shop-1',
      role: 'SELLER',
      active: true,
      shop: { id: 'shop-1', name: 'Shop', currency: 'ETB' },
    },
  ],
};

// Applies a Prisma-style `select` projection so tests verify that sensitive
// fields are actually excluded from query results.
const project = (row: any, select: any): any => {
  if (!select || typeof row !== 'object' || row === null) return row;
  const out: any = {};
  for (const key of Object.keys(select)) {
    const spec = select[key];
    if (spec === true) {
      out[key] = row[key];
    } else if (spec?.select) {
      out[key] = project(row[key], spec.select);
    }
  }
  return out;
};

vi.mock('../src/lib/prisma.js', () => ({
  default: {
    user: {
      findUnique: vi.fn(async ({ where }: any) =>
        where.id === 'user-2' ? sellerUser : ownerUser
      ),
    },
    item: {
      findMany: vi.fn(async ({ select }: any) => {
        state.itemFindManyCalls += 1;
        return state.soldItems.map((item) => project(item, select));
      }),
    },
    returnRecord: {
      findMany: vi.fn(async () => {
        state.returnFindManyCalls += 1;
        return state.returnRows;
      }),
    },
  },
}));

import { buildServer } from '../src/app.js';

let app: Awaited<ReturnType<typeof buildServer>>;
let ownerToken: string;
let sellerToken: string;

const headers = (token?: string) => ({
  ...(token ? { authorization: `Bearer ${token}` } : {}),
  'content-type': 'application/json',
});

const fullSoldItem = {
  id: 'item-1',
  shopId: 'shop-1',
  productId: 'prod-1',
  publicIdentifier: 'ITEM-ABC123',
  uniqueQrCode: 'QR-SECRET123',
  status: 'SOLD',
  costPrice: 50,
  sellingPrice: 100,
  soldAt: new Date('2026-01-01'),
  createdByUserId: 'user-1',
  product: { id: 'prod-1', name: 'Widget', costPrice: 40, defaultSellingPrice: 100 },
};

describe('Returnable items endpoint', () => {
  beforeAll(async () => {
    app = await buildServer();
    ownerToken = app.jwt.sign({ sub: 'user-1' });
    sellerToken = app.jwt.sign({ sub: 'user-2' });
    state.soldItems = [fullSoldItem];
  });

  afterAll(async () => {
    await app.close();
  });

  it('lets a seller list sold items without sensitive fields', async () => {
    state.itemFindManyCalls = 0;

    const response = await app.inject({
      method: 'GET',
      url: '/api/returns/eligible-items?shopId=shop-1',
      headers: headers(sellerToken),
    });

    expect(response.statusCode).toBe(200);
    expect(state.itemFindManyCalls).toBe(1);

    const items = response.json().items;
    expect(items).toHaveLength(1);
    const item = items[0];

    // Fields the return workflow needs
    expect(item.id).toBe('item-1');
    expect(item.publicIdentifier).toBe('ITEM-ABC123');
    expect(item.product?.name).toBe('Widget');

    // Owner-only / sensitive fields must not be present
    for (const key of ['costPrice', 'sellingPrice', 'uniqueQrCode', 'createdByUserId', 'shopId']) {
      expect(item).not.toHaveProperty(key);
    }
    expect(item.product).not.toHaveProperty('costPrice');
    expect(item.product).not.toHaveProperty('defaultSellingPrice');
  });

  it('lets an owner use the same endpoint (owner returns unbroken)', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/returns/eligible-items?shopId=shop-1',
      headers: headers(ownerToken),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().items).toHaveLength(1);
  });

  it('rejects cross-shop access without querying items', async () => {
    state.itemFindManyCalls = 0;

    const response = await app.inject({
      method: 'GET',
      url: '/api/returns/eligible-items?shopId=shop-other',
      headers: headers(sellerToken),
    });

    expect(response.statusCode).toBe(403);
    expect(state.itemFindManyCalls).toBe(0);
  });

  it('rejects unauthenticated requests', async () => {
    state.itemFindManyCalls = 0;

    const response = await app.inject({
      method: 'GET',
      url: '/api/returns/eligible-items?shopId=shop-1',
      headers: headers(),
    });

    expect(response.statusCode).toBe(401);
    expect(state.itemFindManyCalls).toBe(0);
  });

  it('strips item costPrice and staff data from return records for sellers', async () => {
    state.returnRows = [
      {
        id: 'ret-1',
        shopId: 'shop-1',
        itemId: 'item-1',
        reason: 'Defective',
        status: 'RETURNED',
        createdAt: new Date(),
        item: { ...fullSoldItem },
        createdBy: { id: 'user-1', name: 'Owner', email: 'owner@shop.com' },
      },
    ];

    const response = await app.inject({
      method: 'GET',
      url: '/api/returns?shopId=shop-1',
      headers: headers(sellerToken),
    });

    expect(response.statusCode).toBe(200);
    const record = response.json().returns[0];
    expect(record.reason).toBe('Defective');
    expect(record.item.publicIdentifier).toBe('ITEM-ABC123');
    expect(record.item).not.toHaveProperty('costPrice');
    expect(record).not.toHaveProperty('createdBy');

    // Owner still receives full records
    const ownerResponse = await app.inject({
      method: 'GET',
      url: '/api/returns?shopId=shop-1',
      headers: headers(ownerToken),
    });
    expect(ownerResponse.json().returns[0].item.costPrice).toBe(50);
    expect(ownerResponse.json().returns[0].createdBy.email).toBe('owner@shop.com');
  });
});
