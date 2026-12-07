import { API_BASE_URL, getAuthHeaders } from './client';

export interface SellerOverviewRow {
  sellerId: string;
  name: string;
  email: string | null;
  role: string | null;
  membershipActive: boolean | null;
  userActive: boolean | null;
  itemsSold: number;
  salesCount: number;
  revenue: number;
  profit: number;
  margin: number;
  returnedItems: number;
  returnRate: number;
}

export interface SellerOverviewResponse {
  shopId: string;
  from: string | null;
  to: string | null;
  sellers: SellerOverviewRow[];
}

export interface SellerProductRow {
  productId: string;
  name: string;
  unitsSold: number;
  revenue: number;
  cost: number;
  profit: number;
  margin: number;
}

export interface ActivityBucket {
  key: string;
  revenue: number;
  transactions: number;
  itemsSold: number;
}

export interface SellerDetailResponse {
  shopId: string;
  seller: {
    sellerId: string;
    name: string;
    email: string | null;
    role: string | null;
    membershipActive: boolean | null;
    userActive: boolean | null;
  };
  summary: {
    itemsSold: number;
    salesCount: number;
    revenue: number;
    grossRevenue: number;
    profit: number;
    grossProfit: number;
    margin: number;
    avgTransactionValue: number;
    returnedItems: number;
    returnRate: number;
    discounts: number;
    unmatchedReturns: number;
  };
  products: SellerProductRow[];
  activity: {
    granularity: 'day' | 'week' | 'month';
    buckets: ActivityBucket[];
  };
  returns: {
    returnedItems: number;
    returnRate: number;
    topReturnedProducts: { productId: string; name: string; units: number; refundRevenue: number }[];
  };
  payments: { method: string; salesCount: number; revenue: number }[];
}

export interface SellerReportFilters {
  from?: string;
  to?: string;
}

const buildQuery = (shopId: string, filters: SellerReportFilters = {}) => {
  const params = new URLSearchParams({ shopId });
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  return params.toString();
};

const parseError = async (response: Response, fallback: string) => {
  const error = await response.json().catch(() => ({}));
  throw new Error(error.message || fallback);
};

export const reportsApi = {
  async getDashboard(shopId: string): Promise<any> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/reports/dashboard?shopId=${shopId}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to fetch dashboard');
    }

    return await response.json();
  },

  async getProfitReport(shopId: string): Promise<any> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/reports/profit?shopId=${shopId}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to fetch profit report');
    }

    return await response.json();
  },

  async getSellerOverview(shopId: string, filters: SellerReportFilters = {}): Promise<SellerOverviewResponse> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/api/reports/by-seller?${buildQuery(shopId, filters)}`, {
      method: 'GET',
      headers,
    });
    if (!response.ok) return parseError(response, 'Failed to fetch seller overview');
    return await response.json();
  },

  async getSellerDetail(
    shopId: string,
    sellerId: string,
    filters: SellerReportFilters & { granularity?: 'day' | 'week' | 'month' } = {},
  ): Promise<SellerDetailResponse> {
    const headers = await getAuthHeaders();
    const params = new URLSearchParams(buildQuery(shopId, filters));
    if (filters.granularity) params.set('granularity', filters.granularity);
    const response = await fetch(`${API_BASE_URL}/api/reports/by-seller/${sellerId}?${params.toString()}`, {
      method: 'GET',
      headers,
    });
    if (!response.ok) return parseError(response, 'Failed to fetch seller report');
    return await response.json();
  },
};
