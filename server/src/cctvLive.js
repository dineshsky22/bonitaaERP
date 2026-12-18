import { getSetting, setSetting } from './db.js';
import { isSuper } from './auth.js';
import { fence, distanceM } from './geo.js';
import { HttpError } from './util.js';

/**
 * Live CCTV in the ERP.
 *
 * The DVR sends RTSP, which browsers cannot play. go2rtc (free, runs on the clinic PC next to the ERP)
 * reads the DVR and plays it to the browser over WebRTC (video + audio). The browser never talks to go2rtc's
 * API directly: the ERP checks login, camera permission and the location rule, then passes the WebRTC
 * offer to go2rtc and returns its answer. The video itself then flows from go2rtc (port 8555) to the viewer.
 */
export const DEFAULT_LIVE = {
  go2rtc_url: 'http://127.0.0.1:1984', // go2rtc's API on the clinic PC; keep it on 127.0.0.1 so only the ERP can reach it
  owner_anywhere: true,                 // owner / admin may watch from anywhere
  allow_gps: true,                      // phones inside the clinic geofence may watch
  networks: [],                         // extra addresses that count as "the clinic", e.g. the clinic's public IP when the ERP is online
};
export const liveConfig = () => ({ ...DEFAULT_LIVE, ...(getSetting('cctv_live') || {}) });

export function saveLiveConfig(body) {
  const c = liveConfig();
  if (body.go2rtc_url !== undefined) {
    const u = String(body.go2rtc_url).trim().replace(/\/+$/, '');
    if (u && !/^https?:\/\/[^\s/]+(:\d+)?$/.test(u)) throw new HttpError(400, 'go2rtc address must look like http://127.0.0.1:1984');
    c.go2rtc_url = u || DEFAULT_LIVE.go2rtc_url;
  }
  if (body.owner_anywhere !== undefined) c.owner_anywhere = !!body.owner_anywhere;
  if (body.allow_gps !== undefined) c.allow_gps = !!body.allow_gps;
  if (body.networks !== undefined) {
    const list = (Array.isArray(body.networks) ? body.networks : String(body.networks).split(/[\s,]+/)).map((x) => String(x).trim()).filter(Boolean);
    if (list.some((x) => !/^[0-9a-f.:]+$/i.test(x))) throw new HttpError(400, 'Networks must be IP addresses or prefixes, e.g. 49.204.12.7 or 192.168.1.');
    c.networks = list;
  }
  setSetting('cctv_live', c);
  return c;
}

/** The viewer's IP as the ERP server sees it (IPv4-mapped IPv6 cleaned up). */
export const clientIp = (req) => String(req.socket?.remoteAddress || req.ip || '').replace(/^::ffff:/, '');

/** A private / local address means the viewer is on the same network as the ERP (the clinic, when the ERP runs on the clinic PC). */
function onClinicNetwork(ip, cfg) {
  if (cfg.networks.some((n) => ip === n || (n.endsWith('.') && ip.startsWith(n)))) return true;
  if (ip === '127.0.0.1' || ip === '::1') return true;
  if (/^10\./.test(ip) || /^192\.168\./.test(ip)) return true;
  const m = /^172\.(\d+)\./.exec(ip);
  return !!m && Number(m[1]) >= 16 && Number(m[1]) <= 31;
}

/**
 * Location rule for live video:
 *  - owner / admin: anywhere (if allowed in settings)
 *  - anyone on the clinic network (desktop or phone on the clinic Wi-Fi)
 *  - a phone inside the clinic GPS geofence (if allowed)
 */
export function liveAccess(req, coords = {}) {
  const cfg = liveConfig();
  if (isSuper(req.user) && cfg.owner_anywhere) return { allowed: true, via: 'owner' };
  const ip = clientIp(req);
  if (onClinicNetwork(ip, cfg)) return { allowed: true, via: 'network' };
  const lat = Number(coords.lat), lng = Number(coords.lng);
  if (cfg.allow_gps && Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng)) {
    const f = fence();
    const d = distanceM({ lat, lng }, { lat: f.lat, lng: f.lng });
    if (d <= f.radius_m) return { allowed: true, via: 'gps', distance_m: d };
    return { allowed: false, reason: `You are ${d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${d} m`} from the clinic. Live cameras can only be watched at the clinic.` };
  }
  return { allowed: false, reason: cfg.allow_gps
    ? 'Live cameras can only be watched at the clinic. Connect to the clinic Wi-Fi, or allow location on your phone.'
    : 'Live cameras can only be watched on the clinic network.' };
}

async function go2rtc(path, init = {}) {
  const url = `${liveConfig().go2rtc_url}${path}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeout || 8000);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch {
    throw new HttpError(503, 'The camera server (go2rtc) on the clinic PC is not reachable. Check that go2rtc is running.');
  } finally { clearTimeout(timer); }
}

/** Streams go2rtc knows about, or null when go2rtc is not running. */
export async function go2rtcStreams() {
  try {
    const r = await go2rtc('/api/streams', { timeout: 3000 });
    if (!r.ok) return null;
    return Object.keys(await r.json());
  } catch { return null; }
}

/** Pass the browser's WebRTC offer to go2rtc and return its answer. */
export async function webrtcAnswer(stream, sdp) {
  if (!sdp || typeof sdp !== 'string' || !sdp.startsWith('v=0')) throw new HttpError(400, 'Invalid video request');
  const r = await go2rtc(`/api/webrtc?src=${encodeURIComponent(stream)}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'offer', sdp }),
  });
  const text = await r.text();
  if (!r.ok) throw new HttpError(502, `Camera stream "${stream}" did not start (${text.trim().slice(0, 120) || r.status}). Check the DVR address and login in go2rtc.yaml.`);
  try { const j = JSON.parse(text); if (j.sdp) return j.sdp; } catch { /* plain SDP */ }
  if (text.startsWith('v=0')) return text;
  throw new HttpError(502, 'Unexpected answer from the camera server');
}

// ---------------------------------------------------------------- go2rtc.yaml from the DVR details

/** RTSP address formats per DVR brand. {ch} = channel number; sub-stream is lighter and is used for the live grid. */
export const DVR_BRANDS = {
  // #backchannel=0: without it these DVRs answer with audio only (no video track)
  hifocus: { label: 'Hi-Focus', main: 'rtsp://{auth}{ip}:{port}/unicast/c{ch}/s0/live#backchannel=0', sub: 'rtsp://{auth}{ip}:{port}/unicast/c{ch}/s1/live#backchannel=0' },
  hikvision: { label: 'Hikvision / Prama', main: 'rtsp://{auth}{ip}:{port}/Streaming/Channels/{ch}01', sub: 'rtsp://{auth}{ip}:{port}/Streaming/Channels/{ch}02' },
  dahua: { label: 'Dahua / CP Plus', main: 'rtsp://{auth}{ip}:{port}/cam/realmonitor?channel={ch}&subtype=0', sub: 'rtsp://{auth}{ip}:{port}/cam/realmonitor?channel={ch}&subtype=1' },
  xmeye: { label: 'Generic (XMEye / Guard Viewer type)', main: 'rtsp://{ip}:{port}/user={user}&password={pass}&channel={ch}&stream=0.sdp', sub: 'rtsp://{ip}:{port}/user={user}&password={pass}&channel={ch}&stream=1.sdp' },
  custom: { label: 'Other (enter the format)' },
};

/**
 * Build go2rtc.yaml for the DVR. The password is only written into the file; the ERP does not store it.
 * Streams are named cam1, cam2 … (one per channel); the ERP's cameras point to these names.
 */
export function buildGo2rtcYaml(b) {
  const brand = DVR_BRANDS[b.brand] ? b.brand : null;
  if (!brand) throw new HttpError(400, 'Choose the DVR brand');
  const ip = String(b.ip || '').trim();
  if (!/^[a-z0-9.-]+$/i.test(ip)) throw new HttpError(400, 'Enter the DVR IP address, e.g. 192.168.1.50');
  const port = Number(b.port) || 554;
  const channels = Math.trunc(Number(b.channels));
  if (!(channels >= 1 && channels <= 64)) throw new HttpError(400, 'Number of cameras must be 1 to 64');
  const quality = b.quality === 'main' ? 'main' : 'sub';
  const user = String(b.user || '');
  const pass = String(b.password || '');
  const tpl = brand === 'custom' ? String(b.template || '') : DVR_BRANDS[brand][quality];
  if (!tpl.startsWith('rtsp://') || !tpl.includes('{ch}')) throw new HttpError(400, 'The RTSP format must start with rtsp:// and contain {ch} for the channel number');
  const enc = encodeURIComponent;
  const build = (ch, pw) => tpl.replaceAll('{auth}', user ? `${enc(user)}:${pw}@` : '').replaceAll('{ip}', ip).replaceAll('{port}', String(port))
    .replaceAll('{user}', enc(user)).replaceAll('{pass}', pw).replaceAll('{ch}', String(ch));
  const url = (ch) => build(ch, enc(pass));
  const audio = !!b.audio_to_opus;
  const lines = [
    '# go2rtc settings for the Bonitaa ERP (generated). Keep this file private: it contains the DVR login.',
    '# Put it next to go2rtc.exe on the clinic PC and restart go2rtc.',
    'api:',
    '  listen: "127.0.0.1:1984"   # only the ERP on this PC talks to go2rtc',
    'rtsp:',
    '  listen: ""                 # not needed',
    'webrtc:',
    '  listen: ":8555"            # video to phones / desktops on the clinic network (allow in Windows Firewall)',
    'streams:',
  ];
  for (let ch = 1; ch <= channels; ch++) {
    if (audio) {
      lines.push(`  cam${ch}:`, `    - ${url(ch)}`, `    - "ffmpeg:cam${ch}#audio=opus"   # converts the DVR audio for browsers (needs ffmpeg)`);
    } else {
      lines.push(`  cam${ch}: ${url(ch)}`);
    }
  }
  // sample: camera 1's address with the password hidden, to test in VLC
  return { yaml: lines.join('\n') + '\n', streams: Array.from({ length: channels }, (_, i) => `cam${i + 1}`), sample: build(1, '****') };
}
