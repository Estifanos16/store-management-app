import { API_BASE_URL, getAuthHeaders } from './client';

export interface ShopSummary {
  id: string;
  name: string;
  currency: string;
  // SUPERADMIN listing includes platform fields; membership listing includes role.
  status?: 'ACTIVE' | 'SUSPENDED';
  memberCount?: number;
  role?: 'OWNER' | 'SELLER';
}

async function parseError(response: Response, fallback: string): Promise<never> {
  const error = await response.json().catch(() => ({}));
  throw new Error(error.message || fallback);
}

export const shopsApi = {
  async getShops(): Promise<ShopSummary[]> {
    const response = await fetch(`${API_BASE_URL}/api/shops`, {
      headers: await getAuthHeaders(),
    });
    if (!response.ok) await parseError(response, 'Failed to load shops');
    const data = await response.json();
    return data.shops ?? [];
  },
};
