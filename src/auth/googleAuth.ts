/*
 * Browser-only Google sign-in using Google Identity Services (OAuth 2.0 token
 * model). No client secret and no server are involved: Google returns a
 * short-lived access token directly to this page, which is then used to call
 * the Drive API.
 */

/**
 * `drive.file` only gives the app access to files it created itself (its
 * folder, settings, checklists and sessions) — never to the rest of the
 * user's Drive. Google treats it as a non-sensitive scope, so no paid
 * security assessment is needed to publish the app.
 */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const TOKEN_KEY = 'ccr-google-token';

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken(overrides?: { prompt?: string }): void;
}

interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (response: TokenResponse) => void;
    error_callback?: (error: { type: string; message?: string }) => void;
  }): TokenClient;
  revoke(token: string, done?: () => void): void;
  hasGrantedAllScopes(response: TokenResponse, ...scopes: string[]): boolean;
}

declare global {
  interface Window {
    google?: { accounts: { oauth2: GoogleOAuth2 } };
  }
}

interface StoredToken {
  token: string;
  expiresAt: number;
}

let scriptPromise: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = GIS_SRC;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load Google sign-in. Check your internet connection or ad blocker.'));
    };
    document.head.appendChild(el);
  });
  return scriptPromise;
}

export function storedToken(): string | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw) as StoredToken;
    // Treat tokens as expired a minute early to avoid failing mid-request.
    return t.expiresAt - 60_000 > Date.now() ? t.token : null;
  } catch {
    return null;
  }
}

function storeToken(token: string, expiresIn: number) {
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, expiresAt: Date.now() + expiresIn * 1000 }));
}

/**
 * Opens Google's consent/account popup (must be called from a click handler)
 * and resolves with an access token.
 */
export async function signIn(clientId: string, opts: { silent?: boolean } = {}): Promise<string> {
  await loadScript();
  const oauth2 = window.google!.accounts.oauth2;
  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || 'Sign-in failed'));
          return;
        }
        if (!oauth2.hasGrantedAllScopes(response, DRIVE_SCOPE)) {
          reject(new Error('Google Drive access is required. Please sign in again and allow Drive access.'));
          return;
        }
        storeToken(response.access_token, Number(response.expires_in ?? 3600));
        resolve(response.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.type === 'popup_closed' ? 'The sign-in window was closed.' : err.message || err.type));
      },
    });
    client.requestAccessToken({ prompt: opts.silent ? '' : undefined });
  });
}

export function signOut() {
  const token = storedToken();
  sessionStorage.removeItem(TOKEN_KEY);
  if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token);
}

export function forgetToken() {
  sessionStorage.removeItem(TOKEN_KEY);
}
