import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import * as SecureStore from 'expo-secure-store';
import { router } from 'expo-router';
import { User } from '../types/auth';
import { authApi } from '../services/api/authApi';
import { setSuspensionHandler } from '../services/api/client';

interface Shop {
  id: string;
  name: string;
  currency: string;
  role: 'OWNER' | 'SELLER';
  status?: 'ACTIVE' | 'SUSPENDED';
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isOwner: boolean;
  isSeller: boolean;
  isSuperAdmin: boolean;
  currentShop: Shop | null;
  shops: Shop[];
  setCurrentShop: (shop: Shop) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const SHOP_KEY = 'current_shop';
const SHOPS_KEY = 'user_shops';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [currentShop, setCurrentShopState] = useState<Shop | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);

  const setCurrentShop = async (shop: Shop) => {
    setCurrentShopState(shop);
    await SecureStore.setItemAsync(SHOP_KEY, JSON.stringify(shop));
  };

  const loadShops = async () => {
    try {
      const shopsData = await SecureStore.getItemAsync(SHOPS_KEY);
      if (shopsData) {
        setShops(JSON.parse(shopsData));
      }
    } catch (error) {
      console.error('Failed to load shops:', error);
    }
  };

  const loadCurrentShop = async () => {
    try {
      const shopData = await SecureStore.getItemAsync(SHOP_KEY);
      if (shopData) {
        setCurrentShopState(JSON.parse(shopData));
      }
    } catch (error) {
      console.error('Failed to load current shop:', error);
    }
  };

  const refreshUser = async () => {
    try {
      const userData = await authApi.getCurrentUser();
      setUser(userData);

      // Rebuild the shop list from the authenticated user's memberships.
      // This is the authoritative source — persisted SecureStore values may
      // belong to a previously logged-in account.
      const userShops: Shop[] = (userData.memberships ?? []).map((m: any) => ({
        id: m.shopId,
        name: m.shop?.name || 'Unknown Shop',
        currency: m.shop?.currency || 'ETB',
        role: m.role,
        status: m.shop?.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
      }));
      setShops(userShops);
      await SecureStore.setItemAsync(SHOPS_KEY, JSON.stringify(userShops));

      // Validate the persisted current shop against the fresh memberships.
      // A shop selected under a different account must never survive a
      // session change — the backend would (correctly) reject it with 403.
      const savedRaw = await SecureStore.getItemAsync(SHOP_KEY);
      let savedShop: Shop | null = null;
      try {
        savedShop = savedRaw ? JSON.parse(savedRaw) : null;
      } catch {
        savedShop = null;
      }
      // A suspended shop must never become the active shop — even if it was
      // persisted before the suspension. Prefer the saved shop only when it
      // is still active; otherwise fall back to the first active membership.
      const activeShops = userShops.filter((shop) => shop.status !== 'SUSPENDED');
      const validShop = activeShops.find((shop) => shop.id === savedShop?.id)
        ?? activeShops[0]
        ?? null;

      if (validShop) {
        // Normalize the persisted record (role/currency may have changed).
        await setCurrentShop(validShop);
      } else {
        // Stale, suspended, or absent selection: clear it. Users whose shops
        // are all suspended end up with currentShop = null.
        await SecureStore.deleteItemAsync(SHOP_KEY);
        setCurrentShopState(null);
      }
    } catch (error) {
      setUser(null);
    }
  };

  const logout = async () => {
    await authApi.logout();
    setUser(null);
    setCurrentShopState(null);
    setShops([]);
    await SecureStore.deleteItemAsync(SHOP_KEY);
    await SecureStore.deleteItemAsync(SHOPS_KEY);
  };

  // Keep a ref to refreshUser so the suspension handler (registered once)
  // always calls the latest version without re-subscribing every render.
  const refreshUserRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    refreshUserRef.current = refreshUser;
  });

  // Central handling for backend suspension signals (see client.ts fetch
  // interceptor). USER_SUSPENDED flips the in-memory user to inactive so the
  // root navigation guard routes to /suspended immediately; SHOP_SUSPENDED
  // drops the selected shop and returns to shop selection.
  useEffect(() => {
    setSuspensionHandler((code) => {
      if (code === 'USER_SUSPENDED' || code === 'USER_ARCHIVED') {
        setUser((current) => (current ? { ...current, active: false } : current));
        setCurrentShopState(null);
        void SecureStore.deleteItemAsync(SHOP_KEY);
      } else if (code === 'SHOP_SUSPENDED') {
        setCurrentShopState(null);
        void SecureStore.deleteItemAsync(SHOP_KEY);
        // Rebuild memberships so the suspended shop shows its new status and
        // other active shops remain selectable.
        void refreshUserRef.current();
        router.replace('/shop-selection');
      }
    });
    return () => setSuspensionHandler(null);
  }, []);

  useEffect(() => {
    const loadUser = async () => {
      try {
        const token = await authApi.getToken();
        if (token) {
          await loadShops();
          await loadCurrentShop();
          await refreshUser();
        }
      } catch (error) {
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    };

    loadUser();
  }, []);

  const value: AuthContextType = {
    user,
    isAuthenticated: !!user,
    isLoading,
    isOwner: currentShop?.role === 'OWNER',
    isSeller: currentShop?.role === 'SELLER',
    // Platform-level role; SUPERADMIN has no shop memberships by design.
    isSuperAdmin: user?.platformRole === 'SUPERADMIN' || user?.role === 'superadmin',
    currentShop,
    shops,
    setCurrentShop,
    refreshUser,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
