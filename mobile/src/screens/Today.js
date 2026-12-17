import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { api } from '../api';
import { C, s, serif, shadow, F } from '../theme';
import { Badge, Btn, ErrorText, Glow, ask } from '../ui';
import { fmtClock, fmtDay, fmtDist, fmtTime, secondsSince, ymd } from '../format';
import { readPosition } from '../location';
import { modulesFor } from '../modules';

/** Work modules shown on Home, in this order (only those the user may open). HR / personal items stay in "Me". */
const QUICK = ['/appointments', '/walk-ins', '/patients', '/billing', '/inventory', '/doctors/schedule', '/machines', '/services', '/sops', '/', '/alerts', '/assistant'];

/**
 * Home: what the person should work on today (tasks, running timer, quick access to work modules).
 * Attendance history and leave live in the "Me" tab, so they are not the first thing staff see.
 * Only a slim check-in strip stays here, because check-in starts the working day.
 */
export default function Today({ user, goTo, openModule, gps }) {
  const [me, setMe] = useState(null);
  const [timer, setTimer] = useState(null);
  const [tasks, setTasks] = useState(null);
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [, tick] = useState(0);

  const load = useCallback(async () => {
    setError('');
    try {
      const [m, t, list] = await Promise.all([api.get('/hr/attendance/me'), api.get('/tasks/timer'), api.get('/tasks?scope=mine')]);
      setMe(m); setTimer(t); setTasks(list);
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(id); }, []);

  const act = async (what) => {
    setError('');
    try {
      setStep('Finding your location…');
      let coords = null;
      try { coords = await readPosition(); } catch (e) {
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

  const stopTimer = async () => { try { await api.post('/tasks/timer/stop'); await load(); } catch (e) { setError(e.message); } };
  const startTask = async (id) => { try { await api.post(`/tasks/${id}/start`); await load(); } catch (e) { setError(e.message); } };

  const today = ymd();
  const open = (tasks || []).filter((t) => t.status !== 'done');
  const dueToday = open.filter((t) => t.due_date === today).length;
  const overdue = open.filter((t) => t.due_date && t.due_date < today).length;
  const top = open.slice(0, 3); // server already sorts by priority, then due date

  const quick = useMemo(() => {
    const all = modulesFor(user).flatMap((g) => g.items);
    return QUICK.map((p) => all.find((m) => m.path === p)).filter(Boolean).slice(0, 6);
  }, [user]);

  const rec = me?.today;
  const firstName = user.name.replace(/^Dr\.\s*/, '').split(' ')[0];
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <View style={[s.screen, { overflow: 'hidden' }]}>
      {/* Soft colour in the corners: gold top-right, sage bottom-left, a hint of rose top-left */}
      <Glow corner="tr" size={360} strength={0.045} />
      <Glow corner="tl" color="232,160,150" size={240} strength={0.03} />
      <Glow corner="bl" color="150,175,140" size={380} strength={0.04} />
      <ScrollView contentContainerStyle={s.pad} showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>

        {/* Brand hero: logo, greeting and the slim check-in strip (check-in starts the working day) */}
        <View style={[{ backgroundColor: C.ink, borderRadius: 28, padding: 18, gap: 14, overflow: 'hidden' }, shadow, { shadowOpacity: 0.28 }]}>
          <View pointerEvents="none" style={{ position: 'absolute', right: -60, top: -60, width: 190, height: 190, borderRadius: 95, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', right: -30, top: -30, width: 130, height: 130, borderRadius: 65, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', right: 0, top: 0, width: 70, height: 70, borderRadius: 35, borderWidth: 1, borderColor: 'rgba(222,181,82,0.30)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: -40, bottom: -70, width: 160, height: 160, borderRadius: 80, backgroundColor: 'rgba(222,181,82,0.07)' }} />
          <View style={s.between}>
            <Image source={require('../../assets/bonitaa-logo.png')} style={{ width: 132, height: 38 }} resizeMode="contain" accessibilityLabel="Bonitaa Skin & Hair Care" />
            <Pressable onPress={() => goTo('me')} accessibilityRole="button" accessibilityLabel="Me" hitSlop={8}
              style={{ width: 42, height: 42, borderRadius: 21, borderWidth: 1, borderColor: 'rgba(222,181,82,0.5)', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: C.gold, fontFamily: serif, fontSize: 19 }}>{firstName.charAt(0)}</Text>
            </Pressable>
          </View>
          <View>
            <Text style={{ color: C.gold, fontSize: 11, letterSpacing: 1.8, fontFamily: F.bold }}>{greet.toUpperCase()}</Text>
            <Text style={{ color: '#fff', fontFamily: serif, fontSize: 32, marginTop: 2 }} numberOfLines={1}>{firstName}</Text>
            <Text style={{ color: '#a9a296', fontFamily: F.regular, fontSize: 13 }}>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
          </View>
          {me ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)', borderRadius: 999, padding: 5, paddingLeft: 14 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: !rec ? '#f0a43a' : rec.check_out ? '#8f887c' : '#4cc27a' }} />
              <Text style={{ flex: 1, fontSize: 13.5, color: '#eee9df', fontFamily: F.medium }} numberOfLines={1}>
                {step || (!rec ? 'Not checked in yet' : rec.check_out ? `Day done · ${fmtTime(rec.check_in)}–${fmtTime(rec.check_out)}` : `Working since ${fmtTime(rec.check_in)}`)}
              </Text>
              {!rec ? <Btn title="Check in" icon="place" onPress={() => act('check-in')} busy={!!step} style={{ paddingVertical: 9, paddingHorizontal: 16 }} />
                : !rec.check_out ? <Btn title="Check out" kind="line" onPress={() => act('check-out')} busy={!!step} style={{ paddingVertical: 9, paddingHorizontal: 16 }} /> : null}
            </View>
          ) : null}
        </View>
        <GpsNote gps={gps?.state} />
        <ErrorText error={error} />

        {/* Running timer */}
        {timer ? (
          <View style={[s.card, { backgroundColor: C.ink }]}>
            <View style={s.between}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.gold, fontSize: 11, letterSpacing: 1.6, fontFamily: F.bold }}>WORKING ON</Text>
                <Text style={{ color: '#fff', fontSize: 16, fontFamily: F.semi, marginTop: 2 }} numberOfLines={2}>{timer.task_title || 'Task'}</Text>
              </View>
              <Text style={{ fontSize: 24, fontVariant: ['tabular-nums'], color: C.gold, fontFamily: F.bold }}>{fmtClock(secondsSince(timer.started_at))}</Text>
            </View>
            <Btn title="Stop timer" icon="stop" kind="line" onPress={stopTimer} />
          </View>
        ) : null}

        {/* Today's work */}
        <View style={[s.card, { overflow: 'hidden' }]}>
          <View pointerEvents="none" style={{ position: 'absolute', top: -46, right: -46, width: 120, height: 120, borderRadius: 60, borderWidth: 14, borderColor: 'rgba(222,181,82,0.16)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', top: -22, right: -22, width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(222,181,82,0.14)' }} />
          <View style={s.between}>
            <Text style={[s.h2, { fontFamily: serif, fontSize: 21 }]}>Today’s work</Text>
            <Pressable onPress={() => goTo('tasks')} hitSlop={10} accessibilityRole="button" accessibilityLabel="All tasks" style={s.row}>
              <Text style={{ color: C.goldInk, fontFamily: F.semi }}>All tasks</Text><MaterialIcons name="chevron-right" size={20} color={C.goldInk} />
            </Pressable>
          </View>
          <View style={s.row}>
            <Count label="Open" value={tasks ? open.length : '–'} icon="assignment" fg={C.goldInk} bg="#faf1dc" />
            <Count label="Due today" value={tasks ? dueToday : '–'} icon="today" fg="#2952a3" bg="#e9effb" />
            <Count label="Overdue" value={tasks ? overdue : '–'} icon="schedule" fg={overdue ? C.crit : C.muted} bg={overdue ? '#fde8e4' : C.soft} />
          </View>
          {tasks && top.length === 0 ? <Text style={[s.muted, { paddingVertical: 6 }]}>No open tasks. Nice work!</Text> : null}
          {top.map((t) => {
            const late = t.due_date && t.due_date < today;
            const running = !!t.running_since;
            return (
              <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={[s.body, { fontFamily: F.semi }]} numberOfLines={2}>{t.title}</Text>
                  <View style={[s.row, { gap: 6 }]}>
                    <Badge status={t.priority} />
                    {t.due_date ? <Text style={[s.muted, { fontSize: 12.5 }, late && { color: C.crit, fontFamily: F.semi }]}>{late ? 'Overdue · ' : 'Due '}{fmtDay(t.due_date)}</Text> : null}
                  </View>
                </View>
                {running ? <Text style={{ color: C.goldInk, fontFamily: F.bold, fontSize: 12 }}>RUNNING</Text> : (
                  <Pressable onPress={() => startTask(t.id)} accessibilityRole="button" accessibilityLabel={`Start ${t.title}`} hitSlop={6}
                    style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}>
                    <MaterialIcons name="play-arrow" size={22} color={C.gold} />
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>

        {/* Quick access to work modules */}
        {quick.length ? (
          <View style={{ gap: 10 }}>
            <View style={[s.row, { paddingHorizontal: 4 }]}>
              <View style={{ width: 7, height: 7, backgroundColor: C.gold, transform: [{ rotate: '45deg' }] }} />
              <Text style={{ fontSize: 11.5, letterSpacing: 1.6, fontFamily: F.bold, color: C.text }}>QUICK ACCESS</Text>
              <View style={{ flex: 1 }} />
              <Pressable onPress={() => goTo('menu')} hitSlop={10} accessibilityRole="button" accessibilityLabel="All modules">
                <Text style={{ color: C.goldInk, fontFamily: F.semi, fontSize: 13 }}>All modules</Text>
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {quick.map((m) => (
                <Pressable key={m.path} onPress={() => openModule(m)} accessibilityRole="button" accessibilityLabel={m.label}
                  style={({ pressed }) => [{ width: '31%', flexGrow: 1, backgroundColor: '#fff', borderRadius: 20, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center', gap: 8 }, shadow, { shadowOpacity: 0.06 }, pressed && { transform: [{ scale: 0.97 }] }]}>
                  <View style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}>
                    <MaterialIcons name={m.icon} size={22} color={C.gold} />
                  </View>
                  <Text style={{ fontSize: 12.5, fontFamily: F.semi, color: C.text, textAlign: 'center' }} numberOfLines={2}>{m.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Count({ label, value, icon, fg, bg }) {
  return (
    <View style={{ flex: 1, backgroundColor: bg, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 12, overflow: 'hidden' }}>
      <MaterialIcons name={icon} size={46} color={fg} style={{ position: 'absolute', right: -8, bottom: -10, opacity: 0.12 }} />
      <Text style={{ fontSize: 22, fontFamily: F.bold, color: fg }}>{value}</Text>
      <Text style={{ fontSize: 12, fontFamily: F.medium, color: fg, opacity: 0.85 }}>{label}</Text>
    </View>
  );
}

/** Only shown when live GPS needs the person's attention (off, outside, or time lost). */
function GpsNote({ gps }) {
  if (!gps?.tracking) return null;
  const off = gps.status === 'off';
  const away = gps.status === 'outside';
  if (!gps.gps_leave && !off && !away && !(gps.lost_minutes > 0)) return null;
  const color = gps.gps_leave || off ? C.crit : C.warn;
  const text = gps.gps_leave
    ? `Today is marked as leave: GPS lost ${gps.lost_minutes} min (limit ${gps.limit_min}). Ask your manager if this is wrong.`
    : off ? `GPS is off. Turn location on now: after ${gps.limit_min} min without GPS today counts as leave.`
      : away ? `You are outside the clinic (${fmtDist(gps.distance_m)}). Time outside counts as GPS lost.`
        : `GPS lost today: ${gps.lost_minutes} of ${gps.limit_min} min allowed.`;
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: 18, backgroundColor: gps.gps_leave || off ? C.critBg : C.warnBg }}>
      <MaterialIcons name={off ? 'location-off' : 'my-location'} size={20} color={color} />
      <Text style={[s.body, { flex: 1, color, fontSize: 14 }]}>{text}</Text>
    </View>
  );
}
