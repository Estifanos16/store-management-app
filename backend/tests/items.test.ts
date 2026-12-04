import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';

const state = vi.hoisted(() => ({
  itemCreates: [] as any[],
  itemFindManyCalls: 0,
  productRow: { id: 'prod-1', shopId: 'shop-1', defaultSellingPrice: 100 } as any,
  qrItem: null as any,
}));

const ownerUser = {
  id: 'user-1',
  name: 'Owner',
  email: 'owner@shop.com',
  active: true,
  phone: '0911000000',
  emailVerifiedAt: new Date('2026-01-01'),
  phoneVerifiedAt: new Date('2026-01-01'),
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
  phone: '0911000000',
  emailVerifiedAt: new Date('2026-01-01'),
  phoneVerifiedAt: new Date('2026-01-01'),
  memberships: [
    {
      shopId: 'shop-1',
      role: 'SELLER',
      active: true,
      shop: { id: 'shop-1', name: 'Shop', currency: 'ETB' },
    },
  ],
};

vi.mock('../src/lib/prisma.js', () => {
  const tx = {
    item: {
      create: vi.fn(async ({ data }: any) => {
        state.itemCreates.push(data);
        return { id: `item-${state.itemCreates.length}`, ...data };
      }),
    },
  };

  return {
    default: {
      user: {
        findUnique: vi.fn(async ({ where }: any) =>
          where.id === 'user-2' ? sellerUser : ownerUser
        ),
      },
      product: {
        findFirst: vi.fn(async () => state.productRow),
      },
      $transaction: vi.fn(async (cb: any) => cb(tx)),
      item: {
        findFirst: vi.fn(async () => state.qrItem),
        findMany: vi.fn(async () => {
          state.itemFindManyCalls += 1;
          return [];
        }),
      },
    },
  };
});

import { buildServer } from '../src/app.js';

let app: Awaited<ReturnType<typeof buildServer>>;
let ownerToken: string;
let sellerToken: string;

const headers = (token?: string) => ({
  ...(token ? { authorization: `Bearer ${token}` } : {}),
  'content-type': 'application/json',
});

describe('Item registration, QR codes, and authorization', () => {
  beforeAll(async () => {
    app = await buildServer();
    ownerToken = app.jwt.sign({ sub: 'user-1' });
    sellerToken = app.jwt.sign({ sub: 'user-2' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('generates a unique opaque 128-bit QR payload for every registered item', async () => {
    state.itemCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/items',
      headers: headers(ownerToken),
      payload: {
        shopId: 'shop-1',
        productId: 'prod-1',
        quantity: 5,
        costPrice: 50,
      },
    });

    expect(response.statusCode).toBe(201);
    expect(state.itemCreates).toHaveLength(5);

    const qrCodes = state.itemCreates.map((item) => item.uniqueQrCode);
    const publicIds = state.itemCreates.map((item) => item.publicIdentifier);

    for (const qr of qrCodes) {
      expect(qr).toMatch(/^QR-[0-9A-F]{32}$/);
    }
    expect(new Set(qrCodes).size).toBe(5);
    expect(new Set(publicIds).size).toBe(5);

    for (const item of state.itemCreates) {
      expect(item.shopId).toBe('shop-1');
      expect(item.productId).toBe('prod-1');
      expect(item.status).toBe('IN_STOCK');
      expect(item.sellingPrice).toBe(100);
    }
  });

  it('rejects unauthenticated item registration without creating items', async () => {
    state.itemCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/items',
      headers: headers(),
      payload: { shopId: 'shop-1', productId: 'prod-1', quantity: 1, costPrice: 50 },
    });

    expect(response.statusCode).toBe(401);
    expect(state.itemCreates).toHaveLength(0);
  });

  it('rejects seller item registration without creating items', async () => {
    state.itemCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/items',
      headers: headers(sellerToken),
      payload: { shopId: 'shop-1', productId: 'prod-1', quantity: 3, costPrice: 50 },
    });

    expect(response.statusCode).toBe(403);
    expect(state.itemCreates).toHaveLength(0);
  });

  it('rejects seller access to the item list without executing the handler', async () => {
    state.itemFindManyCalls = 0;

    const response = await app.inject({
      method: 'GET',
      url: '/api/items?shopId=shop-1',
      headers: headers(sellerToken),
    });

    expect(response.statusCode).toBe(403);
    expect(state.itemFindManyCalls).toBe(0);
  });

  it('rejects cross-shop item registration without creating items', async () => {
    state.itemCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/items',
      headers: headers(ownerToken),
      payload: { shopId: 'shop-other', productId: 'prod-1', quantity: 1, costPrice: 50 },
    });

    expect(response.statusCode).toBe(403);
    expect(state.itemCreates).toHaveLength(0);
  });

  it('returns 404 when the product does not exist in the shop', async () => {
    state.productRow = null;
    state.itemCreates.length = 0;

    const response = await app.inject({
      method: 'POST',
      url: '/api/items',
      headers: headers(ownerToken),
      payload: {
        shopId: 'shop-1',
        productId: 'missing-product',
        quantity: 2,
        costPrice: 50,
      },
    });

    expect(response.statusCode).toBe(404);
    expect(state.itemCreates).toHaveLength(0);

    state.productRow = { id: 'prod-1', shopId: 'shop-1', defaultSellingPrice: 100 };
  });

  it('lets sellers resolve items by QR but strips costPrice and staff data', async () => {
    state.qrItem = {
      id: 'item-1',
      shopId: 'shop-1',
      productId: 'prod-1',
      publicIdentifier: 'ITEM-ABC',
      uniqueQrCode: 'QR-TEST123',
      status: 'IN_STOCK',
      costPrice: 50,
      sellingPrice: 100,
      createdBy: { id: 'user-1', name: 'Owner', email: 'owner@shop.com' },
      product: { id: 'prod-1', name: 'Widget' },
    };

    const sellerResponse = await app.inject({
      method: 'GET',
      url: '/api/items/by-qr-code?qrCode=QR-TEST123&shopId=shop-1',
      headers: headers(sellerToken),
    });

    expect(sellerResponse.statusCode).toBe(200);
    const sellerItem = sellerResponse.json().item;
    expect(sellerItem.uniqueQrCode).toBe('QR-TEST123');
    expect(sellerItem.sellingPrice).toBe(100);
    expect(sellerItem).not.toHaveProperty('costPrice');
    expect(sellerItem).not.toHaveProperty('createdBy');

    const ownerResponse = await app.inject({
      method: 'GET',
      url: '/api/items/by-qr-code?qrCode=QR-TEST123&shopId=shop-1',
      headers: headers(ownerToken),
    });

    expect(ownerResponse.statusCode).toBe(200);
    expect(ownerResponse.json().item.costPrice).toBe(50);
  });

  it('returns 404 for an unknown QR code lookup', async () => {
    state.qrItem = null;

    const response = await app.inject({
      method: 'GET',
      url: '/api/items/by-qr-code?qrCode=QR-DOESNOTEXIST&shopId=shop-1',
      headers: headers(ownerToken),
    });

    expect(response.statusCode).toBe(404);
  });
});
