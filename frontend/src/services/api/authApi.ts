import * as SecureStore from 'expo-secure-store';
import { User } from '../../types/auth';
import { API_BASE_URL, TOKEN_KEY, getAuthHeaders, storeAuthTokens, clearAuthTokens, refreshSession } from './client';
const USE_MOCK_KEY = 'use_mock_auth';

// Mock user data for development
const MOCK_USERS: { [key: string]: User } = {
  'admin@demo.com': {
    id: 'user-0',
    name: 'Admin User',
    email: 'admin@demo.com',
    phone: '+1111111111',
    emailVerifiedAt: '2026-01-01T00:00:00.000Z',
    phoneVerifiedAt: '2026-01-01T00:00:00.000Z',
    role: 'owner',
    shopId: 'shop-1',
    active: true,
    memberships: [
      {
        shopId: 'shop-1',
        role: 'OWNER',
        shop: {
          id: 'shop-1',
          name: 'Demo Shop',
          currency: 'ETB',
        },
      },
    ],
  },
  'owner@demo.com': {
    id: 'user-1',
    name: 'Store Owner',
    email: 'owner@demo.com',
    phone: '+1234567890',
    emailVerifiedAt: '2026-01-01T00:00:00.000Z',
    phoneVerifiedAt: '2026-01-01T00:00:00.000Z',
    role: 'owner',
    shopId: 'shop-1',
    active: true,
    memberships: [
      {
        shopId: 'shop-1',
        role: 'OWNER',
        shop: {
          id: 'shop-1',
          name: 'Demo Shop',
          currency: 'ETB',
        },
      },
    ],
  },
  'seller@demo.com': {
    id: 'user-2',
    name: 'Store Seller',
    email: 'seller@demo.com',
    phone: '+0987654321',
    emailVerifiedAt: '2026-01-01T00:00:00.000Z',
    phoneVerifiedAt: '2026-01-01T00:00:00.000Z',
    role: 'seller',
    shopId: 'shop-1',
    active: true,
    memberships: [
      {
        shopId: 'shop-1',
        role: 'SELLER',
        shop: {
          id: 'shop-1',
          name: 'Demo Shop',
          currency: 'ETB',
        },
      },
    ],
  },
};

const MOCK_PASSWORDS: { [key: string]: string } = {
  'admin@demo.com': 'admin123',
  'owner@demo.com': 'demo123',
  'seller@demo.com': 'demo123',
};

interface LoginResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
}

interface LoginRequest {
  email: string;
  password: string;
}

interface BackendUser {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  active: boolean;
  mustChangePassword?: boolean;
  platformRole?: 'SUPERADMIN' | null;
  memberships: Array<{
    shopId: string;
    role: 'OWNER' | 'SELLER';
    active?: boolean;
    shop: {
      id: string;
      name: string;
      currency: string;
      status?: 'ACTIVE' | 'SUSPENDED';
    };
  }>;
}

const shouldUseMock = async (): Promise<boolean> => {
  if (!__DEV__) return false;
  const useMock = await SecureStore.getItemAsync(USE_MOCK_KEY);
  return useMock === 'true';
};

const convertBackendUser = (backendUser: BackendUser): User => {
  const isSuperAdmin = backendUser.platformRole === 'SUPERADMIN';
  // The backend returns ALL memberships (blocked ones included). Prefer an
  // active membership when deriving the display role/shop — a deactivated
  // membership must not define the user's current shop role.
  const membership =
    backendUser.memberships?.find((m) => m.active !== false) ??
    backendUser.memberships?.[0];
  return {
    id: backendUser.id,
    name: backendUser.name,
    email: backendUser.email,
    phone: backendUser.phone ?? '',
    emailVerifiedAt: backendUser.emailVerifiedAt ?? null,
    phoneVerifiedAt: backendUser.phoneVerifiedAt ?? null,
    // SUPERADMIN is a platform role, not a shop membership role — it must
    // never be coerced into owner/seller. Shop-less users get no shop role.
    role: isSuperAdmin
      ? 'superadmin'
      : membership?.role === 'OWNER'
        ? 'owner'
        : 'seller',
    shopId: membership?.shopId || '',
    active: backendUser.active,
    mustChangePassword: Boolean(backendUser.mustChangePassword),
    platformRole: isSuperAdmin ? 'SUPERADMIN' : undefined,
    memberships: backendUser.memberships || [],
  };
};

export const authApi = {
  async login(email: string, password: string): Promise<LoginResponse> {
    const useMock = await shouldUseMock();
    
    // Try mock login first for development
    if (useMock) {
      const mockUser = MOCK_USERS[email] || MOCK_USERS[email.toLowerCase()];
      const mockPassword = MOCK_PASSWORDS[email] || MOCK_PASSWORDS[email.toLowerCase()];
      if (mockUser && password === mockPassword) {
        const mockToken = `mock-token-${mockUser.id}-${Date.now()}`;
        const mockRefreshToken = `mock-refresh-${mockUser.id}-${Date.now()}`;
        await SecureStore.setItemAsync(TOKEN_KEY, mockToken);
        await SecureStore.setItemAsync('mock_user_id', mockUser.id);
        return { user: mockUser, accessToken: mockToken, refreshToken: mockRefreshToken };
      }
    }

    const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password } as LoginRequest),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Login failed');
    }

    const data = await response.json();
    const user = convertBackendUser(data.user);
    await storeAuthTokens(data.accessToken, data.refreshToken);
    return { user, accessToken: data.accessToken, refreshToken: data.refreshToken };
  },

  async logout(): Promise<void> {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    if (token && !token.startsWith('mock-token-')) {
      try {
        await fetch(`${API_BASE_URL}/api/auth/logout`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: '{}',
        });
      } catch (error) {
        console.error('Logout API call failed:', error);
      }
    }
    await clearAuthTokens();
    await SecureStore.deleteItemAsync('mock_user_id');
  },

  async getCurrentUser(): Promise<User> {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    
    if (!token) {
      throw new Error('No authentication token found');
    }

    // Handle mock token (development only)
    if (__DEV__ && token.startsWith('mock-token-')) {
      const mockUserId = await SecureStore.getItemAsync('mock_user_id');
      if (mockUserId) {
        const mockUser = Object.values(MOCK_USERS).find(u => u.id === mockUserId);
        if (mockUser) return mockUser;
      }
    }

    // A real (non-mock) token always resolves against the backend, even if
    // the mock-auth flag is still enabled from earlier development.
    let response = await fetch(`${API_BASE_URL}/api/auth/me`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    // Access tokens live 15 minutes — silently rotate via the refresh token
    // once, then retry. Sessions without a usable refresh token still fail.
    if (response.status === 401 && (await refreshSession())) {
      const freshToken = await SecureStore.getItemAsync(TOKEN_KEY);
      response = await fetch(`${API_BASE_URL}/api/auth/me`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${freshToken}`,
          'Content-Type': 'application/json',
        },
      });
    }

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.message || 'Failed to fetch user');
    }

    const backendUser = await response.json();
    return convertBackendUser(backendUser);
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const response = await fetch(`${API_BASE_URL}/api/auth/change-password`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ currentPassword, newPassword }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || 'Failed to change password');
    }
  },

  async updateProfile(data: { name?: string; email?: string; phone?: string | null }): Promise<User> {
    const response = await fetch(`${API_BASE_URL}/api/auth/profile`, {
      method: 'PATCH',
      headers: await getAuthHeaders(),
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || 'Failed to update profile');
    }

    const body = await response.json();
    return convertBackendUser(body.user);
  },

  async requestVerification(type: 'email' | 'phone'): Promise<void> {
    const response = await fetch(`${API_BASE_URL}/api/auth/verification/${type}/request`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: '{}',
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || 'Failed to send verification code');
    }
  },

  async confirmVerification(type: 'email' | 'phone', code: string): Promise<User> {
    const response = await fetch(`${API_BASE_URL}/api/auth/verification/${type}/confirm`, {
      method: 'POST',
      headers: await getAuthHeaders(),
      body: JSON.stringify({ code }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || 'Verification failed');
    }

    const body = await response.json();
    return convertBackendUser(body.user);
  },

  async getToken(): Promise<string | null> {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  },

  async setUseMock(useMock: boolean): Promise<void> {
    await SecureStore.setItemAsync(USE_MOCK_KEY, useMock ? 'true' : 'false');
  },
};
