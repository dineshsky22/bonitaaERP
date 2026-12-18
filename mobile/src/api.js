import { NativeModules, Platform } from 'react-native';
import * as SecureStoreNative from 'expo-secure-store';

// On the phone the login is kept in the secure keystore; in the laptop browser preview, in localStorage.
const SecureStore = Platform.OS === 'web' ? {
  getItemAsync: async (k) => { try { return localStorage.getItem(`bonitaa_app_${k}`); } catch { return null; } },
  setItemAsync: async (k, v) => { try { localStorage.setItem(`bonitaa_app_${k}`, v); } catch { /* private mode */ } },
  deleteItemAsync: async (k) => { try { localStorage.removeItem(`bonitaa_app_${k}`); } catch { /* private mode */ } },
} : SecureStoreNative;

/**
 * Talks to the same Bonitaa ERP server as the website (/api/...).
 * The server address is set on the login screen and kept on the phone, along with the login token.
 */
// While testing with Expo Go the app is loaded from the laptop that also runs the ERP, so the laptop's
// current Wi-Fi address is known from the bundle URL (e.g. http://192.168.1.3:8081/...). Use it, so a new
// address from the router does not break the login. In the browser preview, use the page's own host.
// A built app (APK) has no such URL: it uses the server it was built for (EXPO_PUBLIC_API_URL in eas.json),
// and the address can still be changed on the login screen (e.g. a test server).
const DEV_HOST = (() => {
  if (Platform.OS === 'web') return typeof window !== 'undefined' ? window.location.hostname : null;
  const src = NativeModules?.SourceCode;
  const url = src?.getConstants?.().scriptURL ?? src?.scriptURL ?? '';
  const m = /^https?:\/\/([^/:]+)/.exec(url);
  // Only a plain Wi-Fi address (LAN mode); a tunnel host name does not run the ERP.
  return m && /^(\d{1,3}\.){3}\d{1,3}$/.test(m[1]) ? m[1] : null;
})();

const BUILD_SERVER = (process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
export const DEFAULT_SERVER = DEV_HOST ? `http://${DEV_HOST}:4600` : BUILD_SERVER;

let server = DEFAULT_SERVER;
let token = null;
let onSignedOut = () => {};

export async function loadSession() {
  const saved = await SecureStore.getItemAsync('server');
  // Testing from the laptop (Expo Go or browser preview): the ERP is on that same laptop, so an old saved
  // Wi-Fi address (after the router handed out a new one) is ignored instead of leaving the login stuck.
  const stale = !!DEV_HOST && !!saved && /^https?:\/\/(\d{1,3}\.){3}\d{1,3}(:\d+)?$/.test(saved)
    && !saved.includes(`//${DEV_HOST}:`);
  server = (!stale && saved) || DEFAULT_SERVER;
  token = await SecureStore.getItemAsync('token');
  return { server, token };
}

export const getServer = () => server;
export const getToken = () => token;
export const setSignedOutHandler = (fn) => { onSignedOut = fn; };

export async function setServer(url) {
  server = url.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(server)) server = `http://${server}`;
  await SecureStore.setItemAsync('server', server);
}

export async function setToken(t) {
  token = t;
  if (t) await SecureStore.setItemAsync('token', t);
  else await SecureStore.deleteItemAsync('token');
}

async function request(method, path, body) {
  let res;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    res = await fetch(`${server}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
  } catch {
    throw new Error(`Cannot reach the ERP server at ${server}. Check the phone is on the clinic Wi-Fi and the server address is right.`);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) {
    await setToken(null);
    onSignedOut();
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, b) => request('POST', p, b ?? {}),
  put: (p, b) => request('PUT', p, b ?? {}),
};
