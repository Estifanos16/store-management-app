// Seller performance aggregation for owner-only reports.
//
// All money figures use the price snapshots stored on Sale/SaleItem rows —
// never current product or item prices. Revenue per sale is Sale.totalAmount
// (line totals minus the sale-level discount); per-line revenue is allocated
// proportionally so product breakdowns sum to the sale total. Returns are
// resolved through resolveReturnLine and attributed to the ORIGINAL sale's
// sellerId, never to whoever processed the return.

import { resolveReturnLine } from './returnAdjustments.js';

export type PaymentBucket = Record<string, { salesCount: number; revenue: number }>;

export interface ProductMetric {
  productId: string;
  name: string;
  unitsSold: number;
  revenue: number;
  cost: number;
  profit: number;
  margin: number;
}

export interface SellerMetric {
  sellerId: string;
  itemsSold: number;
  salesCount: number;
  revenue: number; // gross, before returns
  cost: number; // gross COGS, before returns
  profit: number; // gross profit, before returns
  discounts: number; // item-level + sale-level discounts given
  returnedItems: number;
  returnRevenue: number;
  returnCost: number;
  returnProfit: number;
  netRevenue: number;
  netProfit: number;
  margin: number; // netProfit / netRevenue * 100, 0 when revenue <= 0
  returnRate: number; // returnedItems / itemsSold * 100
  unmatchedReturns: number;
  payments: PaymentBucket;
  products: Map<string, ProductMetric>;
  returnedProducts: Map<string, { units: number; refundRevenue: number; name: string | null }>;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const ensureSeller = (map: Map<string, SellerMetric>, sellerId: string): SellerMetric => {
  let m = map.get(sellerId);
  if (!m) {
    m = {
      sellerId,
      itemsSold: 0,
      salesCount: 0,
      revenue: 0,
      cost: 0,
      profit: 0,
      discounts: 0,
      returnedItems: 0,
      returnRevenue: 0,
      returnCost: 0,
      returnProfit: 0,
      netRevenue: 0,
      netProfit: 0,
      margin: 0,
      returnRate: 0,
      unmatchedReturns: 0,
      payments: {},
      products: new Map(),
      returnedProducts: new Map(),
    };
    map.set(sellerId, m);
  }
  return m;
};

const ensureProduct = (m: SellerMetric, productId: string, name?: string | null): ProductMetric => {
  let p = m.products.get(productId);
  if (!p) {
    p = { productId, name: name ?? 'Unknown product', unitsSold: 0, revenue: 0, cost: 0, profit: 0, margin: 0 };
    m.products.set(productId, p);
  }
  return p;
};

export function buildSellerMetrics(sales: any[], returnRecords: any[]): Map<string, SellerMetric> {
  const sellers = new Map<string, SellerMetric>();

  for (const sale of sales ?? []) {
    const sellerId = sale.sellerId;
    if (!sellerId) continue;
    const m = ensureSeller(sellers, sellerId);
    const saleTotal = Number(sale.totalAmount ?? 0);
    const saleDiscount = Number(sale.discount ?? 0);

    m.salesCount += 1;
    m.revenue += saleTotal;
    m.discounts += saleDiscount;

    const method = sale.paymentMethod ?? 'OTHER';
    const bucket = (m.payments[method] ??= { salesCount: 0, revenue: 0 });
    bucket.salesCount += 1;
    bucket.revenue += saleTotal;

    const lines = sale.saleItems ?? [];
    const lineTotalSum = lines.reduce((sum: number, si: any) => sum + Number(si.totalAmount ?? 0), 0);
    // Proportional share of the sale grand total per line — identical
    // allocation to computeReturnAdjustments, so product rows reconcile
    // with seller totals and with return refunds.
    const ratio = lineTotalSum > 0 ? saleTotal / lineTotalSum : 0;

    for (const line of lines) {
      const qty = line.quantity ?? 1;
      const lineRevenue = Number(line.totalAmount ?? 0) * ratio;
      const lineCost = Number(line.costPrice ?? 0) * qty;
      const lineDiscount = Number(line.discount ?? 0);

      m.itemsSold += qty;
      m.cost += lineCost;
      m.discounts += lineDiscount;
      m.profit += lineRevenue - lineCost;

      const product = ensureProduct(m, line.productId, line.product?.name);
      product.unitsSold += qty;
      product.revenue += lineRevenue;
      product.cost += lineCost;
      product.profit += lineRevenue - lineCost;
    }
  }

  const seen = new Set<string>();
  for (const record of returnRecords ?? []) {
    const resolved = resolveReturnLine(record);
    if (!resolved || !resolved.sellerId) {
      const sellerId = record?.sale?.sellerId;
      if (sellerId) ensureSeller(sellers, sellerId).unmatchedReturns += 1;
      continue;
    }

    // Defensive dedupe mirroring computeReturnAdjustments.
    const key = `${record.saleId}:${record.itemId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const m = ensureSeller(sellers, resolved.sellerId);
    m.returnedItems += 1;
    m.returnRevenue += resolved.revenue;
    m.returnCost += resolved.cost;
    m.returnProfit += resolved.profit;

    if (resolved.productId) {
      const rp = m.returnedProducts.get(resolved.productId) ?? { units: 0, refundRevenue: 0, name: null };
      rp.units += 1;
      rp.refundRevenue += resolved.revenue;
      rp.name = rp.name ?? resolved.productName ?? null;
      m.returnedProducts.set(resolved.productId, rp);
    }
  }

  for (const m of sellers.values()) {
    m.netRevenue = m.revenue - m.returnRevenue;
    m.netProfit = m.profit - m.returnProfit;
    m.margin = m.netRevenue > 0 ? (m.netProfit / m.netRevenue) * 100 : 0;
    m.returnRate = m.itemsSold > 0 ? (m.returnedItems / m.itemsSold) * 100 : 0;
    for (const p of m.products.values()) {
      p.revenue = round2(p.revenue);
      p.cost = round2(p.cost);
      p.profit = round2(p.profit);
      p.margin = p.revenue > 0 ? (p.profit / p.revenue) * 100 : 0;
    }
    for (const b of Object.values(m.payments)) b.revenue = round2(b.revenue);
  }

  return sellers;
}

export type ActivityGranularity = 'day' | 'week' | 'month';

export interface ActivityBucket {
  key: string;
  revenue: number;
  transactions: number;
  itemsSold: number;
}

// Buckets COMPLETED sales by Sale.createdAt (the sale timestamp). Returns are
// not bucketed here — they are reported separately in the returns section so
// original sales and returns stay distinguishable.
export function bucketSalesActivity(sales: any[], granularity: ActivityGranularity): ActivityBucket[] {
  const buckets = new Map<string, ActivityBucket>();

  const keyFor = (date: Date): string => {
    const y = date.getUTCFullYear();
    const mo = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    if (granularity === 'month') return `${y}-${mo}`;
    if (granularity === 'day') return `${y}-${mo}-${d}`;
    // Week: Monday-start bucket keyed by its Monday date.
    const day = date.getUTCDay() || 7;
    const monday = new Date(Date.UTC(y, date.getUTCMonth(), date.getUTCDate() - (day - 1)));
    return `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, '0')}-${String(monday.getUTCDate()).padStart(2, '0')}`;
  };

  for (const sale of sales ?? []) {
    if (sale.status && sale.status !== 'COMPLETED') continue;
    const key = keyFor(new Date(sale.createdAt));
    const b = buckets.get(key) ?? { key, revenue: 0, transactions: 0, itemsSold: 0 };
    b.revenue += Number(sale.totalAmount ?? 0);
    b.transactions += 1;
    b.itemsSold += (sale.saleItems ?? []).reduce((sum: number, si: any) => sum + (si.quantity ?? 1), 0);
    buckets.set(key, b);
  }

  return [...buckets.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((b) => ({ ...b, revenue: round2(b.revenue) }));
}
