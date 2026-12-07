// Shared return-adjustment math used by admin stats and shop reports.
//
// A ReturnRecord links to its original Sale via saleId and to the physical
// item via itemId. The refundable amount for a returned line is the item's
// share of the sale's grandTotal: SaleItem.totalAmount is the line total
// (unitPrice - itemDiscount), and the sale-level discount is allocated
// proportionally as grandTotal / sum(lineTotals). This keeps
// sum(refunds) === sale.totalAmount when every line is returned, without
// inventing refund values or mutating historical sales.

export interface ReturnAdjustment {
  /** Total refundable revenue across matched returns. */
  revenue: number;
  /** Total recorded cost of returned items (for COGS netting). */
  cost: number;
  /** Revenue - cost across matched returns. */
  profit: number;
  /** Returns that resolved to a completed sale line. */
  matched: number;
  /** Returns skipped: null/legacy saleId, non-completed sale, or no matching line. */
  unmatched: number;
}

// Resolves one return record to its original sale line and computes the
// refundable revenue / cost / profit share, using the same proportional
// sale-level-discount allocation as computeReturnAdjustments. Returns null
// for unmatched records (null/legacy saleId, non-completed sale, or no
// matching line).
export function resolveReturnLine(record: any) {
  const sale = record?.sale;
  const line = sale?.status === 'COMPLETED'
    ? sale.saleItems?.find((si: any) => si.itemId === record.itemId)
    : undefined;

  if (!sale || !line) return null;

  const lineTotalSum = (sale.saleItems ?? []).reduce(
    (sum: number, si: any) => sum + Number(si.totalAmount ?? 0),
    0,
  );
  const ratio = lineTotalSum > 0 ? Number(sale.totalAmount ?? 0) / lineTotalSum : 0;
  const revenue = Number(line.totalAmount ?? 0) * ratio;
  const cost = Number(line.costPrice ?? 0) * (line.quantity ?? 1);

  return {
    saleId: sale.id,
    sellerId: sale.sellerId ?? null,
    productId: line.productId ?? null,
    productName: line.product?.name ?? null,
    revenue,
    cost,
    profit: revenue - cost,
  };
}

export function computeReturnAdjustments(records: any[]): ReturnAdjustment {
  const seen = new Set<string>();
  const adj: ReturnAdjustment = { revenue: 0, cost: 0, profit: 0, matched: 0, unmatched: 0 };

  for (const record of records ?? []) {
    const resolved = resolveReturnLine(record);
    if (!resolved) {
      adj.unmatched += 1;
      continue;
    }

    // Defensive dedupe: the DB unique constraint prevents this, but legacy or
    // manually-inserted rows could still produce it.
    const key = `${record.saleId}:${record.itemId}`;
    if (seen.has(key)) continue;
    seen.add(key);

    adj.revenue += resolved.revenue;
    adj.cost += resolved.cost;
    adj.profit += resolved.profit;
    adj.matched += 1;
  }

  return adj;
}
