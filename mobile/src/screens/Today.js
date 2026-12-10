import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { MaterialIcons } from '@expo/vector-icons';
import { api } from '../api';
import { C, s } from '../theme';
import { Btn, ErrorText, GeoTag, Header, ask } from '../ui';
import { distanceM, fmtClock, fmtDist, fmtMins, fmtTime, secondsSince } from '../format';

/** Ask for permission and read the phone's GPS. Returns { lat, lng, accuracy } or throws a friendly message. */
async function readPosition() {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') throw new Error('Location permission is off. Allow location for Bonitaa Staff in phone settings to check in.');
  if (!(await Location.hasServicesEnabledAsync())) throw new Error('Location (GPS) is turned off. Turn it on from the quick settings and try again.');
  const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy ?? 0) };
}

const minsBetween = (a, b) => { const [h1, m1] = a.split(':').map(Number); const [h2, m2] = b.split(':').map(Number); return h2 * 60 + m2 - (h1 * 60 + m1); };

export default function Today({ user, onLogout, goTo, openModule, gps }) {
  const [me, setMe] = useState(null);
  const [fence, setFence] = useState(null);
  const [timer, setTimer] = useState(null);
  const [pos, setPos] = useState(null);
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [, tick] = useState(0);

  const load = useCallback(async () => {
    setError('');
    try {
      const [m, f, t] = await Promise.all([api.get('/hr/attendance/me'), api.get('/hr/geofence'), api.get('/tasks/timer')]);
      setMe(m); setFence(f); setTimer(t);
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(id); }, []);

  const locate = async () => {
    setError(''); setStep('Finding your location…');
    try { setPos(await readPosition()); } catch (e) { setError(e.message); } finally { setStep(''); }
  };
  useEffect(() => { locate(); }, []);

  const act = async (what) => {
    setError('');
    try {
      setStep('Finding your location…');
      let coords = null;
      try { coords = await readPosition(); setPos(coords); } catch (e) {
        // No GPS: ask before going ahead. The server then marks it "No GPS" (flag mode) or refuses it (block mode).
        const go = await ask('Location not available', `${e.message}\n\n${what === 'check-in' ? 'Check in' : 'Check out'} without location? It will be marked "No GPS" for the manager.`, 'Continue');
        if (!go) return;
      }
      setStep(what === 'check-in' ? 'Checking in…' : 'Checking out…');
      await api.post(`/hr/attendance/${what}`, { coords, track: what === 'check-in' });
      await load();
      gps?.pingNow(); // start (or stop) live GPS right away
    } catch (e) { setError(e.message); } finally { setStep(''); }
  };

  const isAdmin = user.role === 'owner' || user.role === 'admin';
  const setClinicHere = async () => {
    setError('');
    try {
      const here = pos || await readPosition();
      setPos(here);
      const ok = await ask('Set clinic location here?', `Staff will be "at the clinic" within ${fence?.radius_m ?? 100} m of this spot. Do this while standing inside the clinic.${here.accuracy ? ` (GPS accuracy ±${here.accuracy} m)` : ''}`, 'Set location');
      if (!ok) return;
      setFence(await api.put('/hr/geofence', { lat: Number(here.lat.toFixed(6)), lng: Number(here.lng.toFixed(6)) }));
    } catch (e) { setError(e.message); }
  };

  const stopTimer = async () => {
    try { await api.post('/tasks/timer/stop'); await load(); } catch (e) { setError(e.message); }
  };

  const rec = me?.today;
  const dist = pos && fence ? distanceM(fence, pos) : null;
  const exempt = fence?.exempt?.includes(user.id);
  const inside = dist != null && dist <= fence.radius_m;
  const nowHM = new Date().toTimeString().slice(0, 5);
  const workedNow = rec?.check_in && !rec.check_out ? Math.max(0, minsBetween(rec.check_in, nowHM)) : rec?.worked_minutes;
  const firstName = user.name.replace(/^Dr\.\s*/, '').split(' ')[0];

  return (
    <View style={s.screen}>
      <Header title={`Hi, ${firstName}`} below={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}
        right={<Pressable onPress={async () => { if (await ask('Sign out?', '', 'Sign out', true)) onLogout(); }}
          accessibilityRole="button" accessibilityLabel="Sign out" hitSlop={12}><MaterialIcons name="logout" size={24} color="#cfc8bb" /></Pressable>} />
      <ScrollView contentContainerStyle={s.pad} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); await locate(); setRefreshing(false); }} />}>

        {/* Attendance card */}
        <View style={[s.card, { gap: 14 }]}>
          <View style={s.between}>
            <Text style={s.h2}>Attendance</Text>
            {rec?.check_in ? <GeoTag status={rec.geo_status} distance={rec.distance_m} /> : null}
          </View>
          {!me ? <Text style={s.muted}>Loading…</Text> : !rec ? (
            <>
              <Text style={s.body}>You have not checked in today.</Text>
              <Btn title={step || 'Check in'} icon="place" onPress={() => act('check-in')} busy={!!step} style={{ paddingVertical: 18 }} />
            </>
          ) : !rec.check_out ? (
            <>
              <View style={s.row}>
                <Stat label="Checked in" value={fmtTime(rec.check_in)} />
                <Stat label="Worked so far" value={fmtMins(workedNow)} />
                <Stat label="Late" value={rec.late_minutes ? `${rec.late_minutes}m` : 'No'} tone={rec.late_minutes ? C.warn : undefined} />
              </View>
              <LiveGps gps={gps?.state} />
              <Btn title={step || 'Check out'} icon="logout" kind="dark" onPress={() => act('check-out')} busy={!!step} />
            </>
          ) : (
            <>
              <View style={s.row}>
                <Stat label="In" value={fmtTime(rec.check_in)} />
                <Stat label="Out" value={fmtTime(rec.check_out)} />
                <Stat label="Worked" value={fmtMins(rec.worked_minutes)} />
              </View>
              <View style={s.row}><MaterialIcons name="check-circle" size={18} color={C.good} /><Text style={[s.body, { color: C.good }]}>Day done. See you tomorrow!</Text></View>
              {rec.ot_minutes ? <Text style={s.muted}>Overtime {fmtMins(rec.ot_minutes)} sent for approval.</Text> : null}
            </>
          )}
          <ErrorText error={error} />
        </View>

        {/* Location card */}
        <View style={s.card}>
          <View style={s.between}>
            <Text style={s.h2}>Your location</Text>
            <Pressable onPress={locate} accessibilityRole="button" accessibilityLabel="Refresh location" hitSlop={10} style={s.row}>
              <MaterialIcons name="my-location" size={18} color={C.goldInk} /><Text style={{ color: C.goldInk, fontWeight: '600' }}>Refresh</Text>
            </Pressable>
          </View>
          {step === 'Finding your location…' && !pos ? <Text style={s.muted}>Finding your location…</Text> : dist == null ? (
            <Text style={s.muted}>Location not read yet. Tap Refresh.</Text>
          ) : (
            <>
              <View style={s.row}>
                <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: inside ? C.goodBg : exempt ? C.fieldBg : C.critBg }}>
                  <MaterialIcons name="place" size={24} color={inside ? C.good : exempt ? C.field : C.crit} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.body, { fontWeight: '700' }]}>{inside ? 'You are at the clinic' : exempt ? 'Field work: check-in allowed anywhere' : 'You are outside the clinic area'}</Text>
                  <Text style={s.muted}>{fmtDist(dist)} from the clinic · allowed within {fence.radius_m} m{pos.accuracy ? ` · GPS ±${pos.accuracy} m` : ''}</Text>
                </View>
              </View>
              {!inside && !exempt ? <Text style={s.muted}>{fence.mode === 'block' ? 'Check-in works only inside the clinic area.' : 'You can still check in, but it will be flagged to the owner.'}</Text> : null}
            </>
          )}
          {isAdmin && fence ? (
            <View style={{ borderTopWidth: 1, borderTopColor: C.border, paddingTop: 10, gap: 8 }}>
              <Text style={s.muted}>Admin: clinic location is {fence.lat.toFixed(5)}, {fence.lng.toFixed(5)} · radius {fence.radius_m} m</Text>
              <Btn title="Set clinic location here" icon="my-location" kind="line" onPress={setClinicHere} />
            </View>
          ) : null}
        </View>

        {/* Running task timer */}
        {timer ? (
          <View style={[s.card, { borderColor: C.gold }]}>
            <View style={s.between}>
              <View style={{ flex: 1 }}>
                <Text style={s.muted}>Timer running</Text>
                <Text style={[s.body, { fontWeight: '700' }]} numberOfLines={2}>{timer.task_title || 'Task'}</Text>
              </View>
              <Text style={{ fontSize: 22, fontVariant: ['tabular-nums'], color: C.goldInk, fontWeight: '700' }}>{fmtClock(secondsSince(timer.started_at))}</Text>
            </View>
            <Btn title="Stop timer" icon="stop" kind="line" onPress={stopTimer} />
          </View>
        ) : null}

        <Btn title="Clinic dashboard" icon="dashboard" kind="dark" onPress={() => openModule({ path: '/', label: 'Dashboard' })} />
        <View style={s.row}>
          <Btn title="My tasks" icon="assignment" kind="line" onPress={() => goTo('tasks')} style={{ flex: 1 }} />
          <Btn title="Apply leave" icon="beach-access" kind="line" onPress={() => goTo('leave')} style={{ flex: 1 }} />
        </View>
      </ScrollView>
    </View>
  );
}

function Stat({ label, value, tone }) {
  return (
    <View style={{ flex: 1, backgroundColor: '#faf8f3', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: C.border }}>
      <Text style={[s.muted, { fontSize: 12 }]}>{label}</Text>
      <Text style={{ fontSize: 18, fontWeight: '700', color: tone || C.text, marginTop: 2 }}>{value}</Text>
    </View>
  );
}

/** Live GPS status while checked in (pings are sent by useGpsTracking in App.js). */
function LiveGps({ gps }) {
  if (!gps?.tracking) return null;
  const off = gps.status === 'off';
  const away = gps.status === 'outside';
  const bad = gps.gps_leave || off || away;
  const color = gps.gps_leave ? C.crit : bad || gps.lost_minutes > 0 ? C.warn : C.good;
  const text = gps.gps_leave
    ? `Today is marked as leave: GPS lost ${gps.lost_minutes} min (limit ${gps.limit_min}). Ask your manager if this is wrong.`
    : off ? `GPS is off. Turn location on now: after ${gps.limit_min} min without GPS today counts as leave.`
      : away ? `You are outside the clinic (${fmtDist(gps.distance_m)}). Time outside counts as GPS lost.`
        : gps.lost_minutes > 0 ? `Live GPS on. GPS lost today: ${gps.lost_minutes} of ${gps.limit_min} min allowed.` : 'Live GPS on: you are at the clinic.';
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: 10, backgroundColor: gps.gps_leave || off ? C.critBg : bad ? C.warnBg : C.goodBg }}>
      <MaterialIcons name={off ? 'location-off' : 'my-location'} size={20} color={color} />
      <Text style={[s.body, { flex: 1, color, fontSize: 14 }]}>{text}{'\n'}<Text style={{ fontSize: 12, color: C.muted }}>Last sent {gps.at ? gps.at.toTimeString().slice(0, 5) : '—'}</Text></Text>
    </View>
  );
}
