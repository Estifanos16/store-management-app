import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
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
      !mustChangePassword &&
      !(effectiveUser.emailVerifiedAt && effectiveUser.phone && effectiveUser.phoneVerifiedAt),
  );

  useEffect(() => {
    if (!sessionAuthed) {
      if (pathname !== '/login') router.replace('/login');
      return;
    }
    // User record still hydrating — wait before gating.
    if (!effectiveUser) return;

    if (mustChangePassword) {
      if (pathname !== '/change-password') router.replace('/change-password');
      return;
    }
    if (needsVerification) {
      if (pathname !== '/verify') router.replace('/verify');
      return;
    }
    // Verified users leaving a gate screen go to their role home.
    if (pathname === '/verify' || pathname === '/change-password' || pathname === '/') {
      router.replace(isSuperAdminUser ? '/admin/overview' : '/(tabs)');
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
