/**
 * Barcode scanning for billing. Every way of scanning ends in the same call: onScan(code, source).
 *
 *   'scanner'  USB / Bluetooth scanner gun. These act as a very fast keyboard that types the code and
 *              presses Enter. We accept only machine-speed typing, so a code cannot be typed in by hand.
 *   'camera'   Phone camera. In the Android app the native scanner is used (the app sends the code back
 *              through window.__bonitaaScanResult); in a browser, the built-in BarcodeDetector when available.
 *   'demo'     On-screen demo scanner for presentations. Turn off in Settings → Billing & GST when going live.
 *
 * To add another device (e.g. a serial or cloud scanner), call emitScan(code, 'scanner') from its driver.
 */
import { postToApp } from './inApp.js';

const listeners = new Set();

/** Send a scanned code to whoever is listening (the billing screen). */
export function emitScan(code, source) {
  const c = String(code || '').trim();
  if (c) listeners.forEach((fn) => fn(c, source));
}

export function onScan(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---- Scanner gun: tell machine typing from human typing -----------------------------------------
const MAX_GAP_MS = 45;   // scanner guns send a key every ~5-30 ms; people type at 100 ms+
const MIN_LEN = 4;

/**
 * Listen for a scanner gun anywhere on the page. Keys typed at machine speed and ending in Enter are a scan;
 * the scan's keys are kept out of whatever input has focus.
 */
export function listenForScannerGun() {
  let buf = '';
  let last = 0;
  let fast = true;
  const onKey = (e) => {
    const now = performance.now();
    const gap = now - last;
    last = now;
    if (e.key === 'Enter') {
      const isScan = buf.length >= MIN_LEN && fast;
      const code = buf;
      buf = ''; fast = true;
      if (isScan) { e.preventDefault(); e.stopPropagation(); removeTyped(code); emitScan(code, 'scanner'); }
      return;
    }
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (buf && gap > MAX_GAP_MS) { buf = ''; fast = true; }
    buf += e.key;
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}

/** The gun typed the code into whatever input had focus: take it back out. */
function removeTyped(code) {
  const el = document.activeElement;
  if (!el || !('value' in el) || typeof el.value !== 'string' || !el.value.endsWith(code)) return;
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
  setter?.call(el, el.value.slice(0, -code.length));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

// ---- Camera -----------------------------------------------------------------------------------
export const inNativeApp = typeof window !== 'undefined' && !!window.ReactNativeWebView;
export const browserCameraScan = typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
export const cameraAvailable = inNativeApp || browserCameraScan;

if (typeof window !== 'undefined') {
  // The Android app calls this after its native camera scanner reads a code.
  window.__bonitaaScanResult = (code) => emitScan(code, 'camera');
}

/** Ask the Android app to open its camera scanner. */
export function scanWithAppCamera() {
  postToApp({ type: 'scan' });
}

/** Browser camera scan using the BarcodeDetector API. Returns a stop function. */
export async function startBrowserCamera(video, onError) {
  let stream;
  let stopped = false;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = stream;
    await video.play();
    const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'] });
    const tick = async () => {
      if (stopped) return;
      try {
        const found = await detector.detect(video);
        if (found.length) { emitScan(found[0].rawValue, 'camera'); stop(); return; }
      } catch { /* frame not ready */ }
      setTimeout(tick, 200);
    };
    tick();
  } catch (e) {
    onError?.(e.name === 'NotAllowedError' ? 'Camera permission was refused.' : 'Could not start the camera.');
  }
  function stop() {
    stopped = true;
    stream?.getTracks().forEach((t) => t.stop());
  }
  return stop;
}
