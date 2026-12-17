import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { api } from '../api';
import { C, s, F } from '../theme';
import { Empty, ErrorText, GeoTag, Header } from '../ui';
import { addMonths, fmtDay, fmtMins, fmtMonth, fmtTime, ymd } from '../format';

export default function Attendance({ onBack }) {
  const thisMonth = ymd().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try { setRows(await api.get(`/hr/attendance?month=${month}`)); } catch (e) { setError(e.message); }
  }, [month]);
  useEffect(() => { setRows(null); load(); }, [load]);

  const list = rows || [];
  const late = list.filter((r) => r.late_minutes > 0).length;
  const worked = list.reduce((t, r) => t + (r.worked_minutes || 0), 0);
  const outside = list.filter((r) => r.geo_status === 'outside').length;

  return (
    <View style={s.screen}>
      <Header onBack={onBack} sub="My attendance" title={fmtMonth(month)}
        right={<View style={s.row}>
          <Pressable onPress={() => setMonth(addMonths(month, -1))} accessibilityLabel="Previous month" hitSlop={10}><MaterialIcons name="chevron-left" size={30} color={C.goldInk} /></Pressable>
          <Pressable onPress={() => month < thisMonth && setMonth(addMonths(month, 1))} accessibilityLabel="Next month" hitSlop={10} disabled={month >= thisMonth}>
            <MaterialIcons name="chevron-right" size={30} color={month >= thisMonth ? '#555' : C.gold} />
          </Pressable>
        </View>} />
      <FlatList
        data={list}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={s.pad}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <ErrorText error={error} />
            <View style={s.row}>
              <Box label="Days present" value={rows ? list.length : '–'} />
              <Box label="Late days" value={rows ? late : '–'} tone={late ? C.warn : undefined} />
              <Box label="Hours" value={rows ? fmtMins(worked) : '–'} />
            </View>
            {outside > 0 && <Text style={[s.muted, { color: C.crit }]}>{outside} check-in{outside > 1 ? 's' : ''} outside the clinic area this month.</Text>}
          </View>
        }
        ListEmptyComponent={rows ? <Empty>No attendance this month.</Empty> : <Empty>Loading…</Empty>}
        renderItem={({ item: r }) => (
          <View style={[s.card, { gap: 6, padding: 14 }]}>
            <View style={s.between}>
              <Text style={[s.body, { fontFamily: F.bold }]}>{fmtDay(r.date)}</Text>
              <Text style={s.body}>{r.worked_minutes ? fmtMins(r.worked_minutes) : r.check_out ? '' : 'working'}</Text>
            </View>
            <View style={s.between}>
              <Text style={s.muted}>{fmtTime(r.check_in)} – {r.check_out ? fmtTime(r.check_out) : '…'}{r.late_minutes ? `  ·  late ${r.late_minutes}m` : ''}{r.ot_minutes ? `  ·  OT ${fmtMins(r.ot_minutes)}` : ''}</Text>
              <GeoTag status={r.geo_status} distance={r.distance_m} />
            </View>
          </View>
        )}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
      />
    </View>
  );
}

function Box({ label, value, tone }) {
  return (
    <View style={{ flex: 1, backgroundColor: C.soft, borderRadius: 18, padding: 12 }}>
      <Text style={[s.muted, { fontSize: 12, fontFamily: F.regular }]}>{label}</Text>
      <Text style={{ fontSize: 20, fontFamily: F.bold, color: tone || C.text, marginTop: 2 }}>{value}</Text>
    </View>
  );
}
