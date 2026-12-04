import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';

const state = vi.hoisted(() => ({
  itemFindManyCalls: 0,
  returnFindManyCalls: 0,
  soldItems: [] as any[],
  returnRows: [] as any[],
  item: null as any,
  saleItem: null as any,
  existingReturn: null as any,
  createdReturns: [] as any[],
}));

const tx = {
  saleItem: {
    findFirst: vi.fn(async () => state.saleItem),
  },
  returnRecord: {
    findFirst: vi.fn(async () => state.existingReturn),
    create: vi.fn(async ({ data }: any) => {
      state.createdReturns.push(data);
      return { id: 'ret-new', ...data };
    }),
  },
  item: {
    update: vi.fn(async () => ({})),
  },
  inventoryMovement: {
    create: vi.fn(async () => ({})),
  },
};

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
      findFirst: vi.fn(async () => state.item),
      update: vi.fn(async () => ({})),
    },
    returnRecord: {
      findMany: vi.fn(async () => {
        state.returnFindManyCalls += 1;
        return state.returnRows;
      }),
      findFirst: vi.fn(async () => state.existingReturn),
      create: vi.fn(async ({ data }: any) => {
        state.createdReturns.push(data);
        return { id: 'ret-new', ...data };
      }),
    },
    inventoryMovement: {
      create: vi.fn(async () => ({})),
    },
    $transaction: vi.fn(async (cb: any) => cb(tx)),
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

describe('Return creation links to the original sale', () => {
  beforeAll(async () => {
    app = await buildServer();
    ownerToken = app.jwt.sign({ sub: 'user-1' });
    sellerToken = app.jwt.sign({ sub: 'user-2' });
  });

  afterAll(async () => {
    await app.close();
  });

  const soldItem = { id: 'item-1', shopId: 'shop-1', status: 'SOLD' };
  const completedSaleItem = {
    itemId: 'item-1',
    saleId: 'sale-1',
    sale: { id: 'sale-1', shopId: 'shop-1', status: 'COMPLETED' },
  };

  const postReturn = () =>
    app.inject({
      method: 'POST',
      url: '/api/returns',
      headers: headers(sellerToken),
      payload: { shopId: 'shop-1', itemId: 'item-1', reason: 'Customer changed mind' },
    });

  it('stores saleId from the item’s completed sale', async () => {
    state.item = soldItem;
    state.saleItem = completedSaleItem;
    state.existingReturn = null;
    state.createdReturns = [];

    const response = await postReturn();
    expect(response.statusCode).toBe(201);
    expect(state.createdReturns).toHaveLength(1);
    expect(state.createdReturns[0].saleId).toBe('sale-1');
    expect(state.createdReturns[0].itemId).toBe('item-1');
  });

  it('rejects a return when the sale belongs to another shop', async () => {
    state.item = soldItem;
    state.saleItem = { ...completedSaleItem, sale: { ...completedSaleItem.sale, shopId: 'shop-2' } };
    state.createdReturns = [];

    const response = await postReturn();
    expect(response.statusCode).toBe(400);
    expect(state.createdReturns).toHaveLength(0);
  });

  it('rejects a return when no completed sale exists for the item', async () => {
    state.item = soldItem;
    state.saleItem = null;
    state.createdReturns = [];

    const response = await postReturn();
    expect(response.statusCode).toBe(400);
    expect(state.createdReturns).toHaveLength(0);
  });

  it('rejects a duplicate return for the same item and sale', async () => {
    state.item = soldItem;
    state.saleItem = completedSaleItem;
    state.existingReturn = { id: 'ret-old', itemId: 'item-1', saleId: 'sale-1' };
    state.createdReturns = [];

    const response = await postReturn();
    expect(response.statusCode).toBe(409);
    expect(state.createdReturns).toHaveLength(0);
  });
});
