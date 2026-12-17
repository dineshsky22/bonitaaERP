import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { api } from '../api';
import { C, s, F } from '../theme';
import { Badge, Btn, Empty, ErrorText, Header, Segment } from '../ui';
import { addDays, fmtDay, ymd } from '../format';

const TYPE_LABEL = { casual: 'Casual', sick: 'Sick', lop: 'Loss of pay' };

function DayPicker({ label, value, onChange, min }) {
  const canBack = !min || value > min;
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <View style={[s.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, paddingVertical: 8 }]}>
        <Pressable onPress={() => canBack && onChange(addDays(value, -1))} disabled={!canBack} accessibilityLabel={`${label}: previous day`} hitSlop={8}>
          <MaterialIcons name="chevron-left" size={26} color={canBack ? C.goldInk : '#ccc'} />
        </Pressable>
        <Text style={[s.body, { fontFamily: F.semi }]}>{fmtDay(value)}</Text>
        <Pressable onPress={() => onChange(addDays(value, 1))} accessibilityLabel={`${label}: next day`} hitSlop={8}>
          <MaterialIcons name="chevron-right" size={26} color={C.goldInk} />
        </Pressable>
      </View>
    </View>
  );
}

export default function Leave({ onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [applying, setApplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [form, setForm] = useState({ type: 'casual', from_date: ymd(), to_date: ymd(), reason: '' });

  const load = useCallback(async () => {
    try { setData(await api.get('/hr/leaves?scope=mine')); } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async () => {
    setBusy(true); setError(''); setMsg('');
    try {
      await api.post('/hr/leaves', form);
      setMsg('Leave request sent. Your manager will approve it.');
      setApplying(false);
      setForm({ type: 'casual', from_date: ymd(), to_date: ymd(), reason: '' });
      await load();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const b = data?.balance || {};
  return (
    <View style={s.screen}>
      <Header onBack={onBack} sub="Leave" title="My leave" />
      <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <View style={s.row}>
          {['casual', 'sick'].map((t) => (
            <View key={t} style={{ flex: 1, backgroundColor: C.soft, borderRadius: 18, padding: 12 }}>
              <Text style={[s.muted, { fontSize: 12, fontFamily: F.regular }]}>{TYPE_LABEL[t]} left</Text>
              <Text style={{ fontSize: 22, fontFamily: F.bold, color: C.text }}>{b[t] ? b[t].left : '–'}<Text style={s.muted}>{b[t] ? ` / ${b[t].quota}` : ''}</Text></Text>
            </View>
          ))}
        </View>

        {msg ? <Text style={s.ok}>{msg}</Text> : null}

        {!applying ? <Btn title="Apply for leave" icon="beach-access" onPress={() => { setApplying(true); setMsg(''); setError(''); }} /> : (
          <View style={s.card}>
            <Text style={s.h2}>Apply for leave</Text>
            <Segment options={[['casual', 'Casual'], ['sick', 'Sick'], ['lop', 'LOP']]} value={form.type} onChange={(type) => setForm({ ...form, type })} />
            <View style={s.row}>
              <DayPicker label="From" value={form.from_date} onChange={(v) => setForm({ ...form, from_date: v, to_date: form.to_date < v ? v : form.to_date })} />
            </View>
            <View style={s.row}>
              <DayPicker label="To" value={form.to_date} min={form.from_date} onChange={(v) => setForm({ ...form, to_date: v })} />
            </View>
            <View style={{ gap: 6 }}>
              <Text style={s.label}>Reason</Text>
              <TextInput style={s.input} value={form.reason} onChangeText={(reason) => setForm({ ...form, reason })} placeholder="Optional" accessibilityLabel="Reason" />
            </View>
            <Text style={s.muted}>Apply in advance: a day applied as LOP is deducted 1×, an absence without applying is deducted 2×.</Text>
            <ErrorText error={error} />
            <View style={s.row}>
              <Btn title="Cancel" kind="line" onPress={() => { setApplying(false); setError(''); }} style={{ flex: 1 }} />
              <Btn title="Send request" onPress={submit} busy={busy} style={{ flex: 2 }} />
            </View>
          </View>
        )}
        {!applying ? <ErrorText error={error} /> : null}

        <Text style={[s.h2, { marginTop: 6 }]}>My requests</Text>
        {!data ? <Empty>Loading…</Empty> : data.leaves.length === 0 ? <Empty>No leave requests yet.</Empty> : data.leaves.map((l) => (
          <View key={l.id} style={[s.card, { padding: 14, gap: 6 }]}>
            <View style={s.between}>
              <Text style={[s.body, { fontFamily: F.bold }]}>{TYPE_LABEL[l.type] || l.type} · {l.days} day{l.days === 1 ? '' : 's'}</Text>
              <Badge status={l.status} />
            </View>
            <Text style={s.muted}>{fmtDay(l.from_date)}{l.to_date !== l.from_date ? ` → ${fmtDay(l.to_date)}` : ''}</Text>
            {l.reason ? <Text style={s.body}>{l.reason}</Text> : null}
            {l.decided_by_name ? <Text style={s.muted}>By {l.decided_by_name}{l.decision_note ? `: ${l.decision_note}` : ''}</Text> : null}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
