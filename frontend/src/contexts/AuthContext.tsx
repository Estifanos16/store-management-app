import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import * as SecureStore from 'expo-secure-store';
import { router } from 'expo-router';
import { User } from '../types/auth';
import { authApi } from '../services/api/authApi';
import { setSuspensionHandler, setPendingLoginNotice } from '../services/api/client';

interface Shop {
  id: string;
  name: string;
  currency: string;
  role: 'OWNER' | 'SELLER';
  status?: 'ACTIVE' | 'SUSPENDED';
  // False when the user's membership in this shop was deactivated. Blocked
  // shops stay visible in the selector but can never be entered.
  membershipActive?: boolean;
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

      // Rebuild the shop list from ALL of the authenticated user's
      // memberships — active AND deactivated — so the shop selector can show
      // blocked shops with their status. This is the authoritative source;
      // persisted SecureStore values may belong to a previous account.
      const userShops: Shop[] = (userData.memberships ?? []).map((m: any) => ({
        id: m.shopId,
        name: m.shop?.name || 'Unknown Shop',
        currency: m.shop?.currency || 'ETB',
        role: m.role,
        status: m.shop?.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        membershipActive: m.active !== false,
      }));
      setShops(userShops);
      await SecureStore.setItemAsync(SHOPS_KEY, JSON.stringify(userShops));

      // A shop is enterable only when the membership is active AND the shop
      // itself is not suspended. The backend re-validates both on every
      // request — this is only for navigation.
      const enterableShops = userShops.filter(
        (shop) => shop.membershipActive !== false && shop.status !== 'SUSPENDED',
      );

      // Validate the persisted current shop against the fresh memberships.
      // A shop selected under a different account — or one whose membership
      // was deactivated / shop suspended since — must never silently carry
      // over: the user is sent back to the selector instead of being
      // switched into another shop.
      const savedRaw = await SecureStore.getItemAsync(SHOP_KEY);
      let savedShop: Shop | null = null;
      try {
        savedShop = savedRaw ? JSON.parse(savedRaw) : null;
      } catch {
        savedShop = null;
      }
      const validShop = enterableShops.find((shop) => shop.id === savedShop?.id) ?? null;

      if (validShop) {
        // Normalize the persisted record (role/currency may have changed).
        await setCurrentShop(validShop);
      } else if (userShops.length === 1 && enterableShops.length === 1) {
        // Exactly one membership and it is enterable: there is no "other
        // shop" to switch to, so keep the single-shop convenience entry even
        // when a stale persisted selection existed. Any additional or
        // blocked membership routes through the explicit selector instead.
        await setCurrentShop(enterableShops[0]);
      } else {
        // Stale, blocked, suspended, or absent selection: clear it. The user
        // must explicitly pick a shop — never auto-switch to another one.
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

  // Central handling for backend access signals (see client.ts fetch
  // interceptor). USER_SUSPENDED/USER_ARCHIVED flip the in-memory user to
  // inactive so the root guard routes to /suspended; SHOP_SUSPENDED drops
  // the selected shop and returns to the selector; SHOP_ACCESS_DENIED means
  // the membership behind the current shop was deactivated — the session is
  // revoked entirely and the user must log in again, even if they belong to
  // other shops.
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
        // remains visible (blocked) in the selector. No fallback shop is
        // auto-selected — the user picks explicitly.
        void refreshUserRef.current();
        router.replace('/shop-selection');
      } else if (code === 'SHOP_ACCESS_DENIED') {
        // Membership deactivated: full logout (revokes the refresh token)
        // and back to login with an explanation. Other memberships are NOT
        // touched — they reappear normally on the next login.
        setPendingLoginNotice('membership-deactivated');
        void logout().finally(() => {
          router.replace('/login');
        });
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
