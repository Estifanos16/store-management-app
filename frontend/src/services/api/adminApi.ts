import { API_BASE_URL, getAuthHeaders } from './client';

export interface AdminStats {
  shops: number;
  users: number;
  memberships: Record<string, number>;
  items: Record<string, number>;
  completedSales: number;
  totalRevenue: number;
  totalProfit: number;
  grossRevenue: number;
  grossProfit: number;
  returnedCount: number;
  unmatchedReturns: number;
  returnedRevenue: number;
  returnedProfit: number;
  // Prisma Decimal aggregates serialize as strings over JSON.
  totalExpenses: number | string;
}

export interface AdminShopDetail {
  id: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  currency: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
  updatedAt: string;
  memberCount: number;
  productCount: number;
  itemCount: number;
  soldItemCount: number;
  saleCount: number;
  // Prisma Decimal aggregate serializes as a string over JSON.
  totalRevenue: number | string;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  active: boolean;
  archivedAt?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  verified?: boolean;
  mustChangePassword: boolean;
  platformRole?: 'SUPERADMIN' | null;
  memberships: {
    membershipId?: string;
    shopId: string;
    role: 'OWNER' | 'SELLER';
    active: boolean;
    createdAt?: string;
    shop?: { id: string; name: string; status: string };
  }[];
  membershipCount?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface AdminUserMembership {
  membershipId: string;
  shopId: string;
  role: 'OWNER' | 'SELLER';
  active: boolean;
  createdAt: string;
  shop: { id: string; name: string; status: string; currency?: string };
  addedBy?: { id: string; name: string; email: string } | null;
}

export interface AdminUserDetail {
  user: AdminUser;
  memberships: AdminUserMembership[];
  activity: AdminAuditLog[];
}

export interface AdminMember {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  userActive: boolean;
  mustChangePassword: boolean;
  platformRole?: 'SUPERADMIN' | null;
  role: 'OWNER' | 'SELLER';
  membershipActive: boolean;
  createdAt: string;
  addedBy?: { id: string; name: string; email: string; platformRole?: string | null } | null;
}

export interface AdminAuditLog {
  id: string;
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  resource?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

async function parseError(response: Response, fallback: string): Promise<never> {
  const error = await response.json().catch(() => ({}));
  throw new Error(error.message || fallback);
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
  if (entries.length === 0) return '';
  return '?' + entries.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
}

export const adminApi = {
  async getStats(): Promise<AdminStats> {
    const response = await fetch(`${API_BASE_URL}/api/admin/stats`, {
      headers: await getAuthHeaders(),
    });
    if (!response.ok) await parseError(response, 'Failed to load platform stats');
    return await response.json();
  },

  async getShop(shopId: string): Promise<AdminShopDetail> {
    const response = await fetch(`${API_BASE_URL}/api/admin/shops/${shopId}`, {
      headers: await getAuthHeaders(),
    });
    if (!response.ok) await parseError(response, 'Failed to load shop details');
    const data = await response.json();
    return data.shop;
  },

  async updateShopStatus(shopId: string, status: 'ACTIVE' | 'SUSPENDED'): Promise<AdminShopDetail> {
    const response = await fetch(`${API_BASE_URL}/api/admin/shops/${shopId}/status`, {
      method: 'PATCH',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ status }),
    });
    if (!response.ok) await parseError(response, 'Failed to update shop status');
    const data = await response.json();
    return data.shop;
  },

  async getUsers(params: {
    page?: number;
    pageSize?: number;
    q?: string;
    role?: 'OWNER' | 'SELLER' | 'SUPERADMIN';
    status?: 'all' | 'active' | 'suspended' | 'archived';
    verified?: 'verified' | 'unverified';
  } = {}): Promise<{ users: AdminUser[]; total: number; page: number; pageSize: number }> {
    const response = await fetch(
      `${API_BASE_URL}/api/admin/users${buildQuery({
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 20,
        q: params.q,
        role: params.role,
        status: params.status,
        verified: params.verified,
      })}`,
      { headers: await getAuthHeaders() },
    );
    if (!response.ok) await parseError(response, 'Failed to load users');
    return await response.json();
  },

  async getUserDetail(userId: string): Promise<AdminUserDetail> {
    const response = await fetch(`${API_BASE_URL}/api/admin/users/${userId}`, {
      headers: await getAuthHeaders(),
    });
    if (!response.ok) await parseError(response, 'Failed to load user details');
    return await response.json();
  },

  async setUserArchived(userId: string, archived: boolean): Promise<AdminUser> {
    const response = await fetch(`${API_BASE_URL}/api/admin/users/${userId}/archive`, {
      method: 'PATCH',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ archived }),
    });
    if (!response.ok) await parseError(response, 'Failed to update archive status');
    const data = await response.json();
    return data.user;
  },

  async updateUserStatus(userId: string, active: boolean): Promise<AdminUser> {
    const response = await fetch(`${API_BASE_URL}/api/admin/users/${userId}/status`, {
      method: 'PATCH',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ active }),
    });
    if (!response.ok) await parseError(response, 'Failed to update user status');
    const data = await response.json();
    return data.user;
  },

  async getAuditLogs(params: {
    page?: number;
    pageSize?: number;
    action?: string;
  } = {}): Promise<{ logs: AdminAuditLog[]; total: number; page: number; pageSize: number }> {
    const response = await fetch(
      `${API_BASE_URL}/api/admin/audit-logs${buildQuery({
        page: params.page ?? 1,
        pageSize: params.pageSize ?? 20,
        action: params.action,
      })}`,
      { headers: await getAuthHeaders() },
    );
    if (!response.ok) await parseError(response, 'Failed to load audit logs');
    return await response.json();
  },

  async getMembers(shopId: string): Promise<{ shop: { id: string; name: string; status: string }; members: AdminMember[] }> {
    const response = await fetch(`${API_BASE_URL}/api/admin/shops/${shopId}/members`, {
      headers: await getAuthHeaders(),
    });
    if (!response.ok) await parseError(response, 'Failed to load members');
    return await response.json();
  },

  async addMember(shopId: string, userId: string, role: 'OWNER' | 'SELLER'): Promise<AdminMember> {
    const response = await fetch(`${API_BASE_URL}/api/admin/shops/${shopId}/members`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ userId, role }),
    });
    if (!response.ok) await parseError(response, 'Failed to add member');
    const data = await response.json();
    return data.member;
  },

  async registerMember(
    shopId: string,
    payload: { name: string; email: string; phone?: string; password: string; role: 'OWNER' | 'SELLER' },
  ): Promise<AdminMember> {
    const response = await fetch(`${API_BASE_URL}/api/admin/shops/${shopId}/members/register`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) await parseError(response, 'Failed to register member');
    const data = await response.json();
    return data.member;
  },

  async updateMember(
    shopId: string,
    membershipId: string,
    payload: { role?: 'OWNER' | 'SELLER'; active?: boolean },
  ): Promise<AdminMember> {
    const response = await fetch(`${API_BASE_URL}/api/admin/shops/${shopId}/members/${membershipId}`, {
      method: 'PATCH',
      headers: await getAuthHeaders(),
      body: JSON.stringify(payload),
    });
    if (!response.ok) await parseError(response, 'Failed to update member');
    const data = await response.json();
    return data.member;
  },

  async removeMember(shopId: string, membershipId: string): Promise<void> {
    const response = await fetch(`${API_BASE_URL}/api/admin/shops/${shopId}/members/${membershipId}`, {
      method: 'DELETE',
      headers: await getAuthHeaders(),
      body: '{}',
    });
    if (!response.ok) await parseError(response, 'Failed to remove member');
  },
};
