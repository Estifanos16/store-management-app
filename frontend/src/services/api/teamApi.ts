import { API_BASE_URL, getAuthHeaders } from './client';

export interface TeamMember {
  membershipId?: string;
  userId: string;
  name: string;
  email: string;
  phone?: string | null;
  role: 'OWNER' | 'SELLER';
  membershipActive: boolean;
  userActive: boolean;
  mustChangePassword?: boolean;
  createdAt?: string;
  addedBy?: { id: string; name: string; email: string; platformRole?: string | null } | null;
}

export interface MemberCandidate {
  id: string;
  name: string;
  email: string;
  active: boolean;
  existingMembership: { role: 'OWNER' | 'SELLER'; active: boolean } | null;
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

  async searchCandidates(shopId: string, q: string): Promise<MemberCandidate[]> {
    const response = await fetch(
      `${API_BASE_URL}/api/shops/${shopId}/member-candidates?q=${encodeURIComponent(q)}`,
      { headers: await getAuthHeaders() },
    );
    if (!response.ok) await parseError(response, 'Failed to search users');
    const data = await response.json();
    return data.candidates ?? [];
  },

  async addMember(shopId: string, userId: string): Promise<TeamMember> {
    const response = await fetch(`${API_BASE_URL}/api/shops/${shopId}/members`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ userId }),
    });
    if (!response.ok) await parseError(response, 'Failed to add member');
    const data = await response.json();
    return data.member;
  },

  async registerMember(
    shopId: string,
    payload: { name: string; email: string; phone?: string; password: string },
  ): Promise<TeamMember> {
    const response = await fetch(`${API_BASE_URL}/api/shops/${shopId}/members/register`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) await parseError(response, 'Failed to register member');
    const data = await response.json();
    return data.member;
  },

  async removeMember(shopId: string, userId: string): Promise<void> {
    const response = await fetch(`${API_BASE_URL}/api/shops/${shopId}/team/${userId}`, {
      method: 'DELETE',
      headers: await getAuthHeaders(),
      body: '{}',
    });
    if (!response.ok) await parseError(response, 'Failed to remove member');
  },
};
