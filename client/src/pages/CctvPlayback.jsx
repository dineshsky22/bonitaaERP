import { useEffect, useMemo, useState } from 'react';
import { qs } from '../api.js';
import { useApi } from '../hooks.js';
import { fmtDate, todayStr } from '../format.js';
import { Badge, Empty } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Select from '../components/Select.jsx';

/**
 * CCTV recordings: pick a camera, date and time, play it back and export a clip.
 * Demo player: the screen is simulated. In the live setup it plays the NVR's recording stream
 * (RTSP playback / HLS) for the same camera and time, and "Export clip" asks the NVR for an MP4.
 */
const OPEN = 8 * 3600; // timeline window: 08:00 – 22:00
const CLOSE = 22 * 3600;
const RETENTION_DAYS = 30;

const pad = (n) => String(n).padStart(2, '0');
export const hms = (s) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(Math.floor(s % 60))}`;
export const secsOf = (dt) => { const [h, m, s] = dt.slice(11, 19).split(':').map(Number); return h * 3600 + m * 60 + (s || 0); };
const shiftDate = (d, days) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + days); return x.toISOString().slice(0, 10); };

export default function CctvPlayback({ cams, request }) {
  const [camId, setCamId] = useState(request?.camera_id || cams[0]?.id || '');
  const [date, setDate] = useState(request?.date || todayStr());
  const [pos, setPos] = useState(request?.t ?? 10 * 3600);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [clips, setClips] = useState([]);

  // A "View clip" click in the event log jumps here.
  useEffect(() => {
    if (!request) return;
    setCamId(request.camera_id); setDate(request.date); setPos(Math.max(OPEN, request.t)); setPlaying(true);
  }, [request]);

  useEffect(() => {
    if (!playing) return undefined;
    const id = setInterval(() => setPos((p) => {
      const n = p + 0.25 * speed;
      if (n >= CLOSE) { setPlaying(false); return CLOSE; }
      return n;
    }), 250);
    return () => clearInterval(id);
  }, [playing, speed]);

  const cam = cams.find((c) => String(c.id) === String(camId));
  const events = useApi(camId ? `/monitoring/events${qs({ date, camera_id: camId })}` : null);
  const list = useMemo(() => (events.data || []).map((e) => ({ ...e, t: secsOf(e.occurred_at) })).sort((a, b) => a.t - b.t), [events.data]);
  const now = list.find((e) => pos >= e.t - 3 && pos <= e.t + 25);
  const isToday = date === todayStr();
  const nowSecs = (() => { const d = new Date(); return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(); })();
  const recordedUntil = isToday ? Math.min(CLOSE, nowSecs) : CLOSE;
  const noFootage = pos > recordedUntil;
  const closed = pos < 9 * 3600 || pos > 21 * 3600;
  const seek = (s) => setPos(Math.min(CLOSE, Math.max(OPEN, s)));
  const pct = (s) => `${((s - OPEN) / (CLOSE - OPEN)) * 100}%`;

  const exportClip = () => {
    const from = Math.max(OPEN, pos - 60), to = Math.min(CLOSE, pos + 60);
    setClips((c) => [{ id: Date.now(), cam: cam?.name, date, from, to }, ...c].slice(0, 5));
  };

  return (
    <section className="card playback" id="cctv-playback">
      <div className="card-head">
        <h3>Recordings: retrieve footage</h3>
        <span className="muted small">Kept {RETENTION_DAYS} days on the recorder</span>
      </div>
      <div className="pb-filters">
        <Select value={camId} onChange={(e) => { setCamId(e.target.value); setPlaying(false); }} aria-label="Camera">
          {cams.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <input type="date" value={date} min={shiftDate(todayStr(), -(RETENTION_DAYS - 1))} max={todayStr()} onChange={(e) => { setDate(e.target.value); setPlaying(false); }} aria-label="Date" />
        <input type="time" step="1" value={hms(pos)} onChange={(e) => e.target.value && seek(secsOf(`0000-00-00 ${e.target.value}${e.target.value.length === 5 ? ':00' : ''}`))} aria-label="Go to time" />
      </div>

      <div className="pb-layout">
        <div className="pb-main">
          <div className={`cam-screen big-screen pb-screen ${noFootage ? 'pb-empty' : ''}`}>
            {noFootage ? <span className="cam-nosignal">Not recorded yet</span> : (
              <>
                <div className={`cam-noise ${playing ? '' : 'paused'} ${closed ? 'dim' : ''}`} />
                <span className="pb-badge">{playing ? '▶ PLAYBACK' : '❚❚ PAUSED'}{speed > 1 ? ` · ${speed}×` : ''}</span>
                <span className="cam-time">{fmtDate(date)} {hms(pos)}</span>
                <span className="pb-cam">{cam?.name}</span>
                {closed && <span className="cam-center muted small">Clinic closed: motion-only recording</span>}
                {now && <span className={`pb-event pb-event-${now.severity}`}><Icon name="sparkle" size={14} /> AI: {now.label}</span>}
              </>
            )}
          </div>

          <div className="pb-timeline" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seek(OPEN + ((e.clientX - r.left) / r.width) * (CLOSE - OPEN)); }}
            role="slider" tabIndex={0} aria-label="Recording time" aria-valuemin={OPEN} aria-valuemax={CLOSE} aria-valuenow={Math.round(pos)} aria-valuetext={hms(pos)}
            onKeyDown={(e) => { if (e.key === 'ArrowRight') seek(pos + 60); if (e.key === 'ArrowLeft') seek(pos - 60); }}>
            <div className="pb-recorded" style={{ width: pct(recordedUntil) }} />
            {list.map((e) => (
              <button key={e.id} className={`pb-mark pb-mark-${e.severity}`} style={{ left: pct(e.t) }} title={`${hms(e.t)} · ${e.label}`}
                onClick={(ev) => { ev.stopPropagation(); seek(e.t - 5); setPlaying(true); }} aria-label={`Jump to ${e.label} at ${hms(e.t)}`} />
            ))}
            <div className="pb-head" style={{ left: pct(pos) }} />
          </div>
          <div className="pb-hours">{[8, 10, 12, 14, 16, 18, 20, 22].map((h) => <span key={h} style={{ left: pct(h * 3600) }}>{pad(h)}:00</span>)}</div>

          <div className="pb-controls">
            <button className="icon-btn" onClick={() => seek(pos - 30)} aria-label="Back 30 seconds" title="Back 30 s"><Icon name="rewind" /></button>
            <button className="btn btn-gold pb-play" onClick={() => setPlaying(!playing)} disabled={noFootage}>{playing ? <><Icon name="pause" size={18} /> Pause</> : <><Icon name="play" size={18} /> Play</>}</button>
            <button className="icon-btn" onClick={() => seek(pos + 30)} aria-label="Forward 30 seconds" title="Forward 30 s"><Icon name="forward" /></button>
            <div className="pb-speed" role="group" aria-label="Playback speed">
              {[1, 4, 16].map((s) => <button key={s} className={`chip ${speed === s ? 'chip-on' : ''}`} onClick={() => setSpeed(s)}>{s}×</button>)}
            </div>
            <button className="btn btn-sm pb-export" onClick={exportClip} disabled={noFootage}><Icon name="download" size={16} /> Export 2-min clip</button>
          </div>
          {clips.length > 0 && (
            <ul className="list pb-clips">
              {clips.map((c) => (
                <li key={c.id} className="list-row small">
                  <Icon name="download" size={16} />
                  <div className="grow"><span className="strong">{c.cam}</span> · {fmtDate(c.date)} {hms(c.from)}–{hms(c.to)}</div>
                  <span className="muted">Demo: the recorder exports this as MP4 once connected</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <aside className="pb-side">
          <div className="strong small">AI events on this camera · {fmtDate(date)}</div>
          {!events.data ? <div className="muted small">Loading…</div> : list.length === 0 ? <Empty>No AI events. Use the timeline to browse the footage.</Empty> : (
            <ul className="list pb-events">
              {list.map((e) => (
                <li key={e.id} className={`list-row ${now?.id === e.id ? 'pb-current' : ''}`}>
                  <span className={`sev sev-${e.severity}`} aria-hidden="true" />
                  <div className="grow"><div className="small strong">{e.label}</div><div className="muted small">{hms(e.t)} <Badge status={e.severity} /></div></div>
                  <button className="btn btn-sm" onClick={() => { seek(e.t - 5); setPlaying(true); }}><Icon name="play" size={14} /> Play</button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </section>
  );
}
