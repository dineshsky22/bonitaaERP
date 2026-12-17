import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { api } from '../api';
import { C, s, serif, F } from '../theme';
import { Btn, ErrorText, Header, ask } from '../ui';
import { distanceM, fmtDist } from '../format';
import { readPosition } from '../location';
import Attendance from './Attendance';
import Leave from './Leave';

/**
 * "Me": the personal HR side of the app (attendance history, leave, clinic location, sign out).
 * Kept off the Home screen on purpose, so staff land on their work first.
 */
export default function Me({ user, onLogout }) {
  const [sub, setSub] = useState(null); // 'attendance' | 'leave'
  const [fence, setFence] = useState(null);
  const [pos, setPos] = useState(null);
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try { setFence(await api.get('/hr/geofence')); } catch (e) { setError(e.message); }
  }, []);
  const locate = async () => {
    setError(''); setStep('Finding your location…');
    try { setPos(await readPosition()); } catch (e) { setError(e.message); } finally { setStep(''); }
  };
  useEffect(() => { load(); }, [load]);

  if (sub === 'attendance') return <Attendance onBack={() => setSub(null)} />;
  if (sub === 'leave') return <Leave onBack={() => setSub(null)} />;

  const isAdmin = user.role === 'owner' || user.role === 'admin';
  const dist = pos && fence ? distanceM(fence, pos) : null;
  const exempt = fence?.exempt?.includes(user.id);
  const inside = dist != null && dist <= fence.radius_m;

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

  const name = user.name || '';
  return (
    <View style={s.screen}>
      <Header sub="My account" title="Me" />
      <ScrollView contentContainerStyle={s.pad} showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>

        {/* Profile */}
        <View style={[s.card, { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.ink }]}>
          <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: serif, fontSize: 24, color: C.ink }}>{name.replace(/^Dr\.\s*/, '').charAt(0)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#fff', fontFamily: F.bold, fontSize: 17 }} numberOfLines={1}>{name}</Text>
            <Text style={{ color: '#bdb6a9', fontFamily: F.regular, fontSize: 13 }} numberOfLines={1}>{user.title || (user.role ? user.role[0].toUpperCase() + user.role.slice(1).replace('_', ' ') : '')}</Text>
          </View>
        </View>

        {/* Personal HR */}
        <View style={[s.card, { padding: 6, gap: 0 }]}>
          <Row icon="event-note" label="My attendance" hint="Days, hours and late marks" onPress={() => setSub('attendance')} />
          <View style={{ height: 1, backgroundColor: C.border, marginHorizontal: 14 }} />
          <Row icon="beach-access" label="My leave" hint="Balance and requests" onPress={() => setSub('leave')} />
        </View>

        {/* Location */}
        <View style={s.card}>
          <View style={s.between}>
            <Text style={s.h2}>Location</Text>
            <Pressable onPress={locate} accessibilityRole="button" accessibilityLabel="Check my location" hitSlop={10} style={s.row}>
              <MaterialIcons name="my-location" size={18} color={C.goldInk} /><Text style={{ color: C.goldInk, fontFamily: F.semi }}>{pos ? 'Refresh' : 'Check'}</Text>
            </Pressable>
          </View>
          {step ? <Text style={s.muted}>{step}</Text> : dist == null ? (
            <Text style={s.muted}>Tap Check to see if you are inside the clinic area.</Text>
          ) : (
            <View style={s.row}>
              <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: inside ? C.goodBg : exempt ? C.fieldBg : C.critBg }}>
                <MaterialIcons name="place" size={24} color={inside ? C.good : exempt ? C.field : C.crit} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.body, { fontFamily: F.bold }]}>{inside ? 'You are at the clinic' : exempt ? 'Field work: check-in allowed anywhere' : 'You are outside the clinic area'}</Text>
                <Text style={s.muted}>{fmtDist(dist)} from the clinic · allowed within {fence.radius_m} m{pos.accuracy ? ` · GPS ±${pos.accuracy} m` : ''}</Text>
              </View>
            </View>
          )}
          {isAdmin && fence ? (
            <View style={{ borderTopWidth: 1, borderTopColor: C.border, paddingTop: 10, gap: 8 }}>
              <Text style={s.muted}>Admin: clinic location is {fence.lat.toFixed(5)}, {fence.lng.toFixed(5)} · radius {fence.radius_m} m</Text>
              <Btn title="Set clinic location here" icon="my-location" kind="line" onPress={setClinicHere} />
            </View>
          ) : null}
          <ErrorText error={error} />
        </View>

        <Btn title="Sign out" icon="logout" kind="line" onPress={async () => { if (await ask('Sign out?', '', 'Sign out', true)) onLogout(); }} />
      </ScrollView>
    </View>
  );
}

function Row({ icon, label, hint, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18 }, pressed && { backgroundColor: C.soft }]}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: C.goldSoft, alignItems: 'center', justifyContent: 'center' }}>
        <MaterialIcons name={icon} size={21} color={C.goldInk} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[s.body, { fontFamily: F.semi }]}>{label}</Text>
        <Text style={[s.muted, { fontSize: 12.5 }]}>{hint}</Text>
      </View>
      <MaterialIcons name="chevron-right" size={24} color={C.muted} />
    </Pressable>
  );
}
