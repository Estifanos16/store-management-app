import { API_BASE_URL, getAuthHeaders } from './client';

interface SaleItem {
  itemId: string;
  unitPrice?: number;
  discount?: number;
}

interface CreateSaleData {
  shopId: string;
  paymentMethod: 'CASH' | 'MOBILE_MONEY' | 'CARD' | 'BANK_TRANSFER';
  discount?: number;
  items: SaleItem[];
}

// Prisma Decimal fields serialize as JSON strings; screens call .toFixed()
// on amounts, so normalize money fields to numbers at the API boundary.
const toNumber = (value: unknown): number | undefined => {
  if (value === null || value === undefined) return undefined;
  const n = Number(value);
  return Number.isNaN(n) ? undefined : n;
};

const normalizeSale = (sale: any): any => {
  if (!sale || typeof sale !== 'object') return sale;
  return {
    ...sale,
    discount: toNumber(sale.discount),
    totalAmount: toNumber(sale.totalAmount),
    profit: toNumber(sale.profit),
    saleItems: Array.isArray(sale.saleItems)
      ? sale.saleItems.map((line: any) => ({
          ...line,
          costPrice: toNumber(line.costPrice),
          sellingPrice: toNumber(line.sellingPrice),
          discount: toNumber(line.discount),
          totalAmount: toNumber(line.totalAmount),
        }))
      : sale.saleItems,
  };
};

const normalizeSalesResponse = (body: any) => {
  if (Array.isArray(body?.sales)) {
    return { ...body, sales: body.sales.map(normalizeSale) };
  }
  if (body?.sale) {
    return { ...body, sale: normalizeSale(body.sale) };
  }
  return body;
};

export const salesApi = {
  async getSales(shopId: string): Promise<{ sales: any[] }> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/sales?shopId=${shopId}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to fetch sales');
    }

    return normalizeSalesResponse(await response.json());
  },

  async getSaleById(saleId: string, shopId: string): Promise<{ sale: any }> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/sales/${saleId}?shopId=${shopId}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to fetch sale');
    }

    return normalizeSalesResponse(await response.json());
  },

  async createSale(data: CreateSaleData): Promise<{ sale: any }> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/sales`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to create sale');
    }

    return normalizeSalesResponse(await response.json());
  },
};
