import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

export const TOKEN_KEY = 'auth_token';

const PRODUCTION_API_URL = 'https://store-management-app-et.onrender.com';
const BACKEND_PORT = 3000;

// hostUri looks like "10.161.105.33:8081" (or "exp://host:port") in Expo Go /
// development builds. It always points at the machine running `expo start`,
// which is the same machine that runs the Fastify backend during development.
function metroHost(): string | null {
  const hostUri = Constants.expoConfig?.hostUri;
  if (!hostUri) return null;
  const host = hostUri
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .split('/')[0]
    .split(':')[0];
  return host || null;
}

function resolveApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  const extraUrl = Constants.expoConfig?.extra?.EXPO_PUBLIC_API_BASE_URL as
    | string
    | undefined;

  if (!__DEV__) {
    // Production builds must never derive the API host from the dev server.
    return extraUrl || envUrl || PRODUCTION_API_URL;
  }

  // Development: the Metro host IS the dev machine, so its LAN IP is always
  // current regardless of DHCP changes.
  const host = metroHost();
  if (host) {
    return `http://${host}:${BACKEND_PORT}`;
  }

  // hostUri unavailable (web, some emulators, unusual setups): fall back to
  // explicit configuration, then warn loudly instead of silently using a
  // possibly-stale value.
  const fallback = envUrl || extraUrl;
  if (fallback) {
    console.warn(
      `[api] Metro hostUri unavailable; using configured API URL: ${fallback}`,
    );
    return fallback;
  }

  console.error(
    '[api] Cannot resolve backend URL: expoConfig.hostUri is missing and ' +
      'EXPO_PUBLIC_API_BASE_URL is not set. Start Metro with `npx expo start` ' +
      'on the machine running the backend, or set EXPO_PUBLIC_API_BASE_URL.',
  );
  return 'http://localhost:3000';
}

export const API_BASE_URL = resolveApiBaseUrl();

export async function getAuthHeaders(): Promise<HeadersInit> {
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}
