/**
 * The Bonitaa Android app opens website modules inside a WebView. In that case:
 * - the app draws its own header and menu, so the website hides its sidebar and top bar (class "in-app");
 * - page titles, sign-out and print requests are sent to the app, which handles them natively.
 *
 * The app's laptop browser preview (npm run mobile:web) uses an iframe instead and passes the login token
 * in the URL hash (#app_token=…), which never reaches the server.
 */
const hasWindow = typeof window !== 'undefined';
const framed = hasWindow && window.parent !== window && /(^|[#&])app_token=/.test(window.location.hash);

export const inApp = hasWindow && !!(window.ReactNativeWebView || window.__BONITAA_APP__ || framed);

// Where to post messages in preview mode: the page that framed us.
const parentOrigin = (() => { try { return framed && document.referrer ? new URL(document.referrer).origin : null; } catch { return null; } })();

export function postToApp(msg) {
  if (!inApp) return;
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  else if (framed && parentOrigin) window.parent.postMessage(JSON.stringify(msg), parentOrigin);
}

/** Snapshot of the page with its styles inlined, for the phone's print service. */
function printableHtml() {
  const css = Array.from(document.styleSheets).map((sheet) => {
    try { return Array.from(sheet.cssRules).map((r) => r.cssText).join('\n'); } catch { return ''; }
  }).join('\n');
  const body = document.body.cloneNode(true);
  body.querySelectorAll('script').forEach((el) => el.remove());
  return `<!doctype html><html class="in-app"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<base href="${location.origin}/"><style>${css}</style></head>${body.outerHTML}</html>`;
}

export function setupInApp() {
  if (!inApp) return;
  if (framed) {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('app_token');
    if (token) localStorage.setItem('bonitaa_token', token);
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  document.documentElement.classList.add('in-app');
  // In a real browser frame, normal printing works; only the native app needs the hand-off.
  if (window.ReactNativeWebView) window.print = () => postToApp({ type: 'print', html: printableHtml(), title: document.title });
  window.addEventListener('bonitaa:logout', () => postToApp({ type: 'logout' }));
}
