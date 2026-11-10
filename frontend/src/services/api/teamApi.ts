import { API_BASE_URL, getAuthHeaders } from './client';

export interface TeamMember {
  userId: string;
  name: string;
  email: string;
  role: 'OWNER' | 'SELLER';
  membershipActive: boolean;
  userActive: boolean;
  mustChangePassword?: boolean;
  createdAt?: string;
}

async function parseError(response: Response, fallback: string): Promise<never> {
  const error = await response.json().catch(() => ({}));
  throw new Error(error.message || fallback);
}

export const teamApi = {
  async getTeam(shopId: string): Promise<TeamMember[]> {
    const response = await fetch(`${API_BASE_URL}/api/shops/${shopId}/team`, {
      headers: await getAuthHeaders(),
    });
    if (!response.ok) await parseError(response, 'Failed to load team');
    const data = await response.json();
    return data.members ?? [];
  },

  async createSeller(
    shopId: string,
    payload: { name: string; email: string; password: string },
  ): Promise<TeamMember> {
    const response = await fetch(`${API_BASE_URL}/api/shops/${shopId}/sellers`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) await parseError(response, 'Failed to create seller');
    const data = await response.json();
    return data.member;
  },

  async updateMember(
    shopId: string,
    userId: string,
    payload: { name?: string; email?: string; active?: boolean },
  ): Promise<TeamMember> {
    const response = await fetch(`${API_BASE_URL}/api/shops/${shopId}/team/${userId}`, {
      method: 'PATCH',
      headers: await getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) await parseError(response, 'Failed to update member');
    const data = await response.json();
    return data.member;
  },
};
