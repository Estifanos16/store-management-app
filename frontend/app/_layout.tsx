import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import 'react-native-reanimated';

import { useColorScheme } from '@/components/useColorScheme';
import { authApi } from '../src/services/api/authApi';
import { User } from '../src/types/auth';
import { AuthProvider, useAuth } from '../src/contexts/AuthContext';
import { ThemeProvider as CustomThemeProvider } from '../src/contexts/ThemeContext';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  anchor: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });
  const [isAuthChecked, setIsAuthChecked] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  // Check authentication status and user role on app startup
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const token = await authApi.getToken();
        if (token) {
          try {
            const userData = await authApi.getCurrentUser();
            setUser(userData);
            setIsAuthenticated(true);
          } catch (err) {
            // getCurrentUser already attempted a token refresh; a failure here
            // means the session is unrecoverable — send the user to login
            // instead of leaving the app stuck with no user record.
            console.warn('Failed to fetch user data:', err);
            setIsAuthenticated(false);
            setUser(null);
          }
        } else {
          setIsAuthenticated(false);
          setUser(null);
        }
      } catch (error) {
        setIsAuthenticated(false);
        setUser(null);
      } finally {
        setIsAuthChecked(true);
      }
    };

    if (loaded) {
      checkAuth();
    }
  }, [loaded]);

  if (!loaded || !isAuthChecked) {
    return null;
  }

  return (
    <CustomThemeProvider>
      <AuthProvider>
        <RootLayoutNav isAuthenticated={isAuthenticated} user={user} />
      </AuthProvider>
    </CustomThemeProvider>
  );
}

function RootLayoutNav({ isAuthenticated, user }: { isAuthenticated: boolean; user: User | null }) {
  const colorScheme = useColorScheme();
  const router = useRouter();
  const pathname = usePathname();
  const { user: authUser, isLoading: authLoading } = useAuth();
  const effectiveUser = authUser ?? user;
  // The isAuthenticated prop is captured once at app start (token presence);
  // AuthContext is the live source after login/logout. While AuthContext is
  // still hydrating, fall back to the startup check so cold starts don't
  // bounce authenticated users to /login.
  const sessionAuthed = Boolean(authUser) || (isAuthenticated && authLoading);
  const mustChangePassword = Boolean(effectiveUser?.mustChangePassword);
  const isSuperAdminUser =
    effectiveUser?.platformRole === 'SUPERADMIN' || effectiveUser?.role === 'superadmin';

  // Mandatory contact verification: both email and phone (with a saved phone
  // number) must be verified before any protected screen is reachable. The
  // backend enforces the same rule — this guard only shapes navigation.
  const needsVerification = Boolean(
    effectiveUser &&
      effectiveUser.active !== false &&
      !mustChangePassword &&
      !(effectiveUser.emailVerifiedAt && effectiveUser.phone && effectiveUser.phoneVerifiedAt),
  );

  // The (tabs) index route reports pathname '/', identical to the app root —
  // there is no separate index screen, so "/" cannot be distinguished from
  // "user is on the Dashboard tab" by pathname alone. RootLayoutNav mounts
  // once per app launch and the app always starts on '/', so the FIRST guard
  // evaluation is the only cold start: consume a flag there and never apply
  // the '/' redirect again (otherwise picking a shop → Dashboard → '/' would
  // bounce multi-shop users back to /shop-selection forever).
  const isColdStart = useRef(true);

  useEffect(() => {
    const coldStart = isColdStart.current;
    isColdStart.current = false;
    if (!sessionAuthed) {
      if (pathname !== '/login') router.replace('/login');
      return;
    }
    // User record still hydrating — wait before gating.
    if (!effectiveUser) return;

    // Suspended accounts go straight to the suspended screen — before the
    // password/verification gates, since the backend denies them everything
    // except /me and logout anyway.
    if (effectiveUser.active === false) {
      if (pathname !== '/suspended') router.replace('/suspended');
      return;
    }
    if (mustChangePassword) {
      if (pathname !== '/change-password') router.replace('/change-password');
      return;
    }
    if (needsVerification) {
      if (pathname !== '/verify') router.replace('/verify');
      return;
    }
    // Verified users leaving a gate screen go to their role home. Non-admin
    // users with exactly one membership enter it directly; anyone with
    // multiple memberships (active or suspended) always sees the selector.
    // The '/' redirect applies only on the cold-start evaluation.
    if (pathname === '/verify' || pathname === '/change-password' || (pathname === '/' && coldStart)) {
      const memberships = effectiveUser.memberships ?? [];
      const enterable = memberships.filter(
        (m: any) => m.active !== false && m.shop?.status !== 'SUSPENDED',
      );
      router.replace(
        isSuperAdminUser
          ? '/admin/overview'
          : memberships.length === 1 && enterable.length === 1
            ? '/(tabs)'
            : '/shop-selection',
      );
    }
  }, [sessionAuthed, effectiveUser, mustChangePassword, needsVerification, isSuperAdminUser, pathname, router]);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen 
          name="login" 
          options={{ headerShown: false }}
        />
        <Stack.Screen 
          name="(tabs)" 
          options={{ headerShown: false }}
        />
        <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
      </Stack>
    </ThemeProvider>
  );
}
