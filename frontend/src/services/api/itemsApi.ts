import { API_BASE_URL, getAuthHeaders } from './client';

interface Item {
  id: string;
  shopId: string;
  productId: string;
  publicIdentifier: string;
  uniqueQrCode: string;
  status: 'IN_STOCK' | 'SOLD' | 'RETURNED' | 'DAMAGED' | 'LOST';
  // Stripped by the backend for SELLER-role QR lookups; owners always receive it.
  costPrice?: number;
  sellingPrice: number;
  registeredAt: string;
  soldAt?: string;
  createdByUserId?: string;
  product?: {
    id: string;
    name: string;
    description?: string;
    brand?: string;
    defaultSellingPrice: number;
  };
}

interface CreateItemData {
  shopId: string;
  productId: string;
  quantity: number;
  costPrice: number;
  sellingPrice?: number;
}

interface UpdateItemStatusData {
  shopId: string;
  status: 'IN_STOCK' | 'SOLD' | 'RETURNED' | 'DAMAGED' | 'LOST';
  reason?: string;
}

// Prisma Decimal fields serialize as JSON strings (e.g. "4500"). Screens
// call .toFixed() on prices, so normalize them to numbers at the boundary —
// same convention as productsApi mapping Number(defaultSellingPrice).
const toNumber = (value: unknown): number | undefined => {
  if (value === null || value === undefined) return undefined;
  const n = Number(value);
  return Number.isNaN(n) ? undefined : n;
};

const normalizeItem = (item: any): Item => {
  if (!item || typeof item !== 'object') return item;
  return {
    ...item,
    costPrice: toNumber(item.costPrice),
    sellingPrice: toNumber(item.sellingPrice),
    product: item.product
      ? { ...item.product, defaultSellingPrice: toNumber(item.product.defaultSellingPrice) }
      : item.product,
  } as Item;
};

const normalizeItemResponse = (body: any) => {
  if (Array.isArray(body?.items)) {
    return { ...body, items: body.items.map(normalizeItem) };
  }
  if (body?.item) {
    return { ...body, item: normalizeItem(body.item) };
  }
  return body;
};

export const itemsApi = {
  async getItems(shopId: string, status?: string): Promise<{ items: Item[] }> {
    const headers = await getAuthHeaders();
    const queryParams = new URLSearchParams({ shopId });
    if (status) queryParams.append('status', status);
    
    const response = await fetch(`${API_BASE_URL}/api/items?${queryParams.toString()}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to fetch items');
    }

    return normalizeItemResponse(await response.json());
  },

  async getItemById(itemId: string, shopId: string): Promise<{ item: Item }> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/items/${itemId}?shopId=${shopId}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to fetch item');
    }

    return normalizeItemResponse(await response.json());
  },

  async createItems(data: CreateItemData): Promise<{ items: Item[]; count: number }> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/items`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to create items');
    }

    return normalizeItemResponse(await response.json());
  },

  async updateItemStatus(itemId: string, data: UpdateItemStatusData): Promise<{ item: Item }> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/items/${itemId}/status`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to update item status');
    }

    return normalizeItemResponse(await response.json());
  },

  async getItemByQRCode(qrCode: string, shopId: string): Promise<{ item: Item }> {
    const headers = await getAuthHeaders();
    
    const response = await fetch(`${API_BASE_URL}/api/items/by-qr-code?qrCode=${encodeURIComponent(qrCode)}&shopId=${shopId}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to fetch item by QR code');
    }

    return normalizeItemResponse(await response.json());
  },
};
