import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { currentPosition, playLive } from '../liveView.js';
import { ErrorNote, Field, Modal } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

/**
 * Live CCTV status for this viewer: is the camera server (go2rtc) running, and may they watch from where they are.
 * The phone's position is asked for only when the network check alone does not allow viewing.
 */
export function useLiveStatus() {
  const [status, setStatus] = useState(null);
  const [coords, setCoords] = useState(null);
  const load = useCallback(async () => {
    try {
      let s = await api.get('/monitoring/live/status');
      let pos = null;
      if (s.connected && !s.access.allowed) {
        pos = await currentPosition();
        if (pos) s = await api.get(`/monitoring/live/status?lat=${pos.lat}&lng=${pos.lng}`);
      }
      setCoords(pos);
      setStatus(s);
    } catch (e) { setStatus({ connected: false, streams: [], access: { allowed: false, reason: e.message }, error: e.message }); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const canPlay = (cam) => !!(status?.connected && status.access.allowed && cam.stream_name && status.streams.includes(cam.stream_name));
  return { status, coords, reload: load, canPlay };
}

/** One live camera picture. Sound only when asked and the room's microphone is on. */
export function LiveVideo({ cam, coords, withAudio = false, className = '' }) {
  const video = useRef(null);
  const [state, setState] = useState('connecting');
  const [error, setError] = useState('');
  useEffect(() => {
    let stop = null;
    let gone = false;
    setState('connecting'); setError('');
    playLive(video.current, cam.id, { withAudio: withAudio && !!cam.mic_enabled, coords, onState: (s) => !gone && setState(s) })
      .then((s) => { if (gone) s(); else stop = s; })
      .catch((e) => { if (!gone) { setState('failed'); setError(e.message); } });
    return () => { gone = true; stop?.(); };
  }, [cam.id, cam.mic_enabled, withAudio, coords]);
  return (
    <div className={`cam-screen live-screen ${className}`}>
      <video ref={video} autoPlay playsInline muted={!(withAudio && cam.mic_enabled)} />
      {state === 'connected' && <span className="cam-live">● LIVE</span>}
      {state !== 'connected' && state !== 'failed' && <span className="cam-center muted small">Connecting…</span>}
      {state === 'failed' && <span className="cam-center small live-err">{error || 'Camera did not connect'}</span>}
      {cam.has_mic ? <span className={`cam-mic ${cam.mic_enabled && withAudio ? 'on' : ''}`} title={cam.mic_enabled ? (withAudio ? 'Sound on' : 'Open the camera to hear sound') : 'Sound is off for this room'}><Icon name="mic" size={14} /></span> : null}
    </div>
  );
}

const VIA = { owner: 'owner access, from anywhere', network: 'on the clinic network', gps: 'inside the clinic (GPS)' };

/** One line above the camera grid saying whether live video is on, and why not. */
export function LiveBanner({ status, isSuper, onSetup }) {
  if (!status) return null;
  let tone = ''; let text;
  if (!status.connected) {
    text = 'Live video is not connected yet. The tiles show the demo feed until the camera server (go2rtc) runs on the clinic PC.';
  } else if (!status.access.allowed) {
    tone = 'warn'; text = status.access.reason;
  } else {
    tone = 'ok'; text = `Live video on: ${VIA[status.access.via] || 'allowed'}. ${status.streams.length} camera stream${status.streams.length === 1 ? '' : 's'} available.`;
  }
  return (
    <div className={`live-banner ${tone}`}>
      <Icon name="cctv" size={16} /><span className="grow">{text}</span>
      {isSuper && <button className="btn btn-sm" onClick={onSetup}><Icon name="settings" size={14} /> Live setup</button>}
    </div>
  );
}

/** Owner / admin: connection settings, the location rule, go2rtc.yaml from the DVR details, and creating the DVR cameras. */
export function LiveSetup({ status, onClose, onChanged }) {
  const cfg = status?.config || {};
  const brands = status?.brands || {};
  const [conn, setConn] = useState({ go2rtc_url: cfg.go2rtc_url || '', owner_anywhere: cfg.owner_anywhere ?? true, allow_gps: cfg.allow_gps ?? true, networks: (cfg.networks || []).join(', ') });
  const [dvr, setDvr] = useState({ brand: 'hifocus', ip: '', port: 554, user: 'admin', password: '', channels: 14, quality: 'sub', audio_to_opus: false, template: '' });
  const [yaml, setYaml] = useState(null);
  const [names, setNames] = useState('');
  const [replace, setReplace] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const run = async (fn) => { setError(''); setMsg(''); try { await fn(); } catch (e) { setError(e.message); } };

  const saveConn = () => run(async () => { await api.put('/monitoring/live/config', conn); setMsg('Saved.'); onChanged(); });
  const makeYaml = () => run(async () => setYaml(await api.post('/monitoring/live/go2rtc-config', dvr)));
  const download = () => {
    const url = URL.createObjectURL(new Blob([yaml.yaml], { type: 'text/yaml' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'go2rtc.yaml' });
    a.click(); URL.revokeObjectURL(url);
  };
  const setupCams = () => run(async () => {
    const list = names.split('\n').map((x) => x.replace(/^\s*(ch(annel)?|camera)?\s*\d+\s*[-–:.)]\s*/i, '').trim());
    const r = await api.post('/monitoring/live/setup-cameras', { channels: dvr.channels, names: list, replace });
    setMsg(`${r.created} camera${r.created === 1 ? '' : 's'} added${r.removed ? `, ${r.removed} sample camera${r.removed === 1 ? '' : 's'} removed` : ''}.`);
    onChanged();
  });
  const d = (k) => ({ value: dvr[k], onChange: (e) => setDvr({ ...dvr, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }) });

  return (
    <Modal title="Live CCTV setup" onClose={onClose} wide>
      <div className="stack">
        <section>
          <h4>1. Camera server (go2rtc on the clinic PC)</h4>
          <div className="form-grid">
            <Field label="go2rtc address" hint="On the clinic PC this stays http://127.0.0.1:1984"><input value={conn.go2rtc_url} onChange={(e) => setConn({ ...conn, go2rtc_url: e.target.value })} /></Field>
            <Field label="Also counts as the clinic network" hint="Only if the ERP is hosted online: the clinic's internet IP"><input value={conn.networks} onChange={(e) => setConn({ ...conn, networks: e.target.value })} placeholder="e.g. 49.204.12.7" /></Field>
            <label className="check"><input type="checkbox" checked={conn.owner_anywhere} onChange={(e) => setConn({ ...conn, owner_anywhere: e.target.checked })} /> Owner / admin can watch from anywhere</label>
            <label className="check"><input type="checkbox" checked={conn.allow_gps} onChange={(e) => setConn({ ...conn, allow_gps: e.target.checked })} /> Phones inside the clinic GPS area can watch</label>
            <div className="form-actions field-full"><button className="btn btn-primary" onClick={saveConn}>Save</button></div>
          </div>
          <p className="muted small">Everyone else can watch only from the clinic network (clinic Wi-Fi / LAN). Who can see each camera is set per camera.</p>
        </section>

        <section>
          <h4>2. go2rtc settings file from the DVR details</h4>
          <div className="form-grid">
            <Field label="DVR brand"><Select {...d('brand')}>{Object.entries(brands).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Number of cameras (channels)"><input type="number" min="1" max="64" {...d('channels')} /></Field>
            <Field label="DVR IP address"><input {...d('ip')} placeholder="192.168.1.50" /></Field>
            <Field label="RTSP port"><input type="number" {...d('port')} /></Field>
            <Field label="DVR username"><input {...d('user')} autoComplete="off" /></Field>
            <Field label="DVR password" hint="Only written into the file; not saved in the ERP"><input type="password" {...d('password')} autoComplete="new-password" /></Field>
            <Field label="Quality"><Select {...d('quality')}><option value="sub">Sub-stream (lighter, for the grid)</option><option value="main">Main stream (full quality)</option></Select></Field>
            {dvr.brand === 'custom' && <Field label="RTSP format" full hint="Use {user} {pass} {ip} {port} {ch}"><input {...d('template')} placeholder="rtsp://{user}:{pass}@{ip}:{port}/ch{ch}" /></Field>}
            <label className="check field-full"><input type="checkbox" {...d('audio_to_opus')} checked={dvr.audio_to_opus} /> Convert DVR audio for browsers (only if sound does not play; needs ffmpeg on the clinic PC)</label>
            <div className="form-actions field-full"><button className="btn" onClick={makeYaml}>Make go2rtc.yaml</button></div>
          </div>
          {yaml && (
            <div className="stack">
              <p className="small">Test camera 1 in VLC first: <code className="code">{yaml.sample}</code> (use the real password).</p>
              <pre className="code yaml-box">{yaml.yaml.replace(/(rtsp:\/\/[^:@\s]*:)[^@\s]*@/g, '$1****@').replace(/password=[^&\s]*/g, 'password=****')}</pre>
              <div className="row-gap"><button className="btn btn-primary" onClick={download}><Icon name="download" size={14} /> Download go2rtc.yaml</button>
                <span className="muted small">The password is shown hidden here but is in the downloaded file. Keep the file only on the clinic PC.</span></div>
            </div>
          )}
        </section>

        <section>
          <h4>3. Add the DVR cameras to the ERP</h4>
          <Field label={`Room names, one per line (optional), for ${dvr.channels} cameras`} full>
            <textarea rows={5} value={names} onChange={(e) => setNames(e.target.value)} placeholder={'1 - Reception\n2 - Waiting lounge\n3 - Dr. Monica room'} />
          </Field>
          <label className="check"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Remove the sample cameras</label>
          <div className="form-actions"><button className="btn btn-primary" onClick={setupCams}>Add {dvr.channels} DVR cameras</button></div>
        </section>
        {msg && <div className="scan-msg ok" role="status">{msg}</div>}
        <ErrorNote error={error} />
      </div>
    </Modal>
  );
}
