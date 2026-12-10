import { Platform } from 'react-native';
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
// Default: the laptop running the ERP on the office Wi-Fi. Change it on the login screen.
export const DEFAULT_SERVER = 'http://192.168.1.4:4600';

let server = DEFAULT_SERVER;
let token = null;
let onSignedOut = () => {};

export async function loadSession() {
  server = (await SecureStore.getItemAsync('server')) || DEFAULT_SERVER;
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
