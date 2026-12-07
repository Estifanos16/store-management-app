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

// Central suspension signal. Every API module parses errors independently,
// so the only truly central interception point is fetch itself: inspect
// failed responses for the backend's `code` field and notify the registered
// handler (AuthContext). The response is cloned before reading, so callers
// still receive an unconsumed body.
export type SuspensionCode =
  | 'USER_SUSPENDED'
  | 'USER_ARCHIVED'
  | 'SHOP_SUSPENDED'
  | 'SHOP_ACCESS_DENIED';
type SuspensionHandler = (code: SuspensionCode) => void;

let suspensionHandler: SuspensionHandler | null = null;
const lastNotifiedAt = new Map<SuspensionCode, number>();
const NOTIFY_DEDUPE_MS = 2000;

export function setSuspensionHandler(handler: SuspensionHandler | null): void {
  suspensionHandler = handler;
}

// One-shot message for the login screen (e.g. "your shop access was
// revoked"). Set by AuthContext during forced logout; consumed once by
// login.tsx on mount. Survives navigation races that URL params cannot.
let pendingLoginNotice: string | null = null;

export function setPendingLoginNotice(notice: string | null): void {
  pendingLoginNotice = notice;
}

export function consumePendingLoginNotice(): string | null {
  const notice = pendingLoginNotice;
  pendingLoginNotice = null;
  return notice;
}

const notifySuspension = (code: SuspensionCode) => {
  const now = Date.now();
  const last = lastNotifiedAt.get(code) ?? 0;
  if (now - last < NOTIFY_DEDUPE_MS) return;
  lastNotifiedAt.set(code, now);
  suspensionHandler?.(code);
};

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const response = await originalFetch(input, init);
  if (!response.ok) {
    try {
      const body = await response.clone().json().catch(() => null);
      const code = body?.code;
      if (
        code === 'USER_SUSPENDED' ||
        code === 'USER_ARCHIVED' ||
        code === 'SHOP_SUSPENDED' ||
        code === 'SHOP_ACCESS_DENIED'
      ) {
        notifySuspension(code);
      }
    } catch {
      // Never let suspension detection break the original request.
    }
  }
  return response;
}) as typeof fetch;

export const REFRESH_TOKEN_KEY = 'auth_refresh_token';
const TOKEN_EXPIRY_KEY = 'auth_token_expires_at';
// Refresh slightly early so a request never races the 15-minute access-token
// expiry.
const EXPIRY_SKEW_MS = 60 * 1000;

let refreshInFlight: Promise<boolean> | null = null;

export async function clearAuthTokens(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  await SecureStore.deleteItemAsync(TOKEN_EXPIRY_KEY);
}

export async function storeAuthTokens(
  accessToken: string,
  refreshToken: string,
  expiresInSeconds = 15 * 60,
): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, accessToken);
  await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
  await SecureStore.setItemAsync(
    TOKEN_EXPIRY_KEY,
    String(Date.now() + expiresInSeconds * 1000),
  );
}

// Exchanges the stored refresh token for a new token pair. The backend
// rotates refresh tokens, so the new pair must always be persisted.
// Deduplicated: concurrent callers share one in-flight refresh.
export function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
      const accessToken = await SecureStore.getItemAsync(TOKEN_KEY);
      // Mock dev sessions and legacy sessions without a stored refresh token
      // cannot be refreshed — leave them untouched.
      if (!refreshToken || (accessToken ?? '').startsWith('mock-token-')) {
        return false;
      }
      try {
        const response = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (!response.ok) {
          await clearAuthTokens();
          return false;
        }
        const data = await response.json();
        await storeAuthTokens(data.accessToken, data.refreshToken);
        return true;
      } catch {
        return false;
      }
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

// Proactively refreshes the access token when it is expired or about to
// expire. Returns true when a usable access token exists afterwards.
export async function ensureFreshAccessToken(): Promise<boolean> {
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  if (!token) return false;
  if (token.startsWith('mock-token-')) return true;

  const expiresAtRaw = await SecureStore.getItemAsync(TOKEN_EXPIRY_KEY);
  const expiresAt = expiresAtRaw ? Number(expiresAtRaw) : null;
  // No recorded expiry (session created before this feature): leave the token
  // alone; a 401-retry in getCurrentUser covers that path.
  if (expiresAt === null || Date.now() < expiresAt - EXPIRY_SKEW_MS) {
    return true;
  }
  return refreshSession();
}

export async function getAuthHeaders(): Promise<HeadersInit> {
  await ensureFreshAccessToken();
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}
