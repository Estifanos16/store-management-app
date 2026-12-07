// Date-range helpers for owner reports. All bounds are local-day based and
// emitted as ISO 8601 strings for the backend's `from`/`to` query params.

export type ReportPeriod = 'today' | 'week' | 'month' | 'year' | 'all' | 'custom';

export interface ReportRange {
  from?: string;
  to?: string;
}

export const PERIOD_LABELS: Record<ReportPeriod, string> = {
  today: 'Today',
  week: 'This Week',
  month: 'This Month',
  year: 'This Year',
  all: 'All Time',
  custom: 'Custom',
};

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function rangeForPeriod(period: ReportPeriod, customFrom?: string, customTo?: string): ReportRange {
  const now = new Date();
  const today = startOfDay(now);

  switch (period) {
    case 'today':
      return { from: today.toISOString(), to: now.toISOString() };
    case 'week': {
      // Monday-start current week through now.
      const day = today.getDay() || 7;
      const monday = new Date(today);
      monday.setDate(today.getDate() - (day - 1));
      return { from: monday.toISOString(), to: now.toISOString() };
    }
    case 'month':
      return { from: new Date(today.getFullYear(), today.getMonth(), 1).toISOString(), to: now.toISOString() };
    case 'year':
      return { from: new Date(today.getFullYear(), 0, 1).toISOString(), to: now.toISOString() };
    case 'custom': {
      const from = customFrom ? new Date(`${customFrom}T00:00:00`) : undefined;
      const to = customTo ? new Date(`${customTo}T23:59:59.999`) : undefined;
      return {
        from: from && !Number.isNaN(from.getTime()) ? from.toISOString() : undefined,
        to: to && !Number.isNaN(to.getTime()) ? to.toISOString() : undefined,
      };
    }
    case 'all':
    default:
      return {};
  }
}

// "Dec 1" / "Dec 1 – Dec 5" style label for the active range.
export function describeRange(range: ReportRange): string {
  if (!range.from && !range.to) return 'All time';
  const fmt = (iso?: string) => {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  if (range.from && range.to) {
    const sameDay = fmt(range.from) === fmt(range.to) &&
      new Date(range.from).toDateString() === new Date(range.to).toDateString();
    return sameDay ? fmt(range.from) : `${fmt(range.from)} – ${fmt(range.to)}`;
  }
  return range.from ? `From ${fmt(range.from)}` : `Until ${fmt(range.to)}`;
}
