import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import { api } from '../api';
import { C, s, F } from '../theme';
import { Badge, Btn, Empty, ErrorText, Header, Segment } from '../ui';
import { fmtClock, fmtDay, fmtMins, secondsSince, ymd } from '../format';

export default function Tasks() {
  const [tasks, setTasks] = useState(null);
  const [filter, setFilter] = useState('open');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [, tick] = useState(0);

  const load = useCallback(async () => {
    setError('');
    try { setTasks(await api.get('/tasks?scope=mine')); } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(id); }, []);

  const run = async (id, fn) => {
    setBusyId(id); setError('');
    try { await fn(); await load(); } catch (e) { setError(e.message); } finally { setBusyId(null); }
  };

  const today = ymd();
  const list = (tasks || []).filter((t) => (filter === 'open' ? t.status !== 'done' : t.status === 'done'));

  return (
    <View style={s.screen}>
      <Header sub="Tasks & time" title="My tasks" />
      <FlatList
        data={list}
        keyExtractor={(t) => String(t.id)}
        contentContainerStyle={s.pad}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <Segment options={[['open', `Open${tasks ? ` (${tasks.filter((t) => t.status !== 'done').length})` : ''}`], ['done', 'Done']]} value={filter} onChange={setFilter} />
            <ErrorText error={error} />
          </View>
        }
        ListEmptyComponent={tasks ? <Empty>{filter === 'open' ? 'No open tasks. Nice!' : 'Nothing finished yet.'}</Empty> : <Empty>Loading…</Empty>}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        renderItem={({ item: t }) => {
          const running = !!t.running_since;
          const overdue = t.due_date && t.due_date < today && t.status !== 'done';
          const live = running ? Math.floor(secondsSince(t.running_since) / 60) : 0;
          return (
            <View style={[s.card, running && { borderColor: C.gold, borderWidth: 2 }]}>
              <View style={[s.between, { alignItems: 'flex-start' }]}>
                <Text style={[s.body, { fontFamily: F.bold, flex: 1 }]}>{t.title}</Text>
                <Badge status={t.priority} />
              </View>
              {t.patient_name ? <Text style={s.muted}>Patient: {t.patient_name}{t.patient_code ? ` (${t.patient_code})` : ''}</Text> : null}
              {t.description ? <Text style={s.body} numberOfLines={3}>{t.description}</Text> : null}
              <View style={[s.row, { flexWrap: 'wrap' }]}>
                <Badge status={t.status} />
                {t.due_date ? <Text style={[s.muted, overdue && { color: C.crit, fontFamily: F.bold }]}>Due {fmtDay(t.due_date)}</Text> : null}
                <Text style={s.muted}>· {fmtMins((t.logged_minutes || 0) + live)} logged</Text>
              </View>
              {running ? <Text style={{ fontSize: 22, fontFamily: F.bold, color: C.goldInk, fontVariant: ['tabular-nums'] }}>{fmtClock(secondsSince(t.running_since))}</Text> : null}
              {t.status !== 'done' && (
                <View style={s.row}>
                  {running
                    ? <Btn title="Stop" icon="stop" kind="dark" style={{ flex: 1 }} busy={busyId === t.id} onPress={() => run(t.id, () => api.post('/tasks/timer/stop'))} />
                    : <Btn title="Start timer" icon="play-arrow" style={{ flex: 1 }} busy={busyId === t.id} onPress={() => run(t.id, () => api.post(`/tasks/${t.id}/start`))} />}
                  <Btn title="Done" icon="check-circle" kind="line" style={{ flex: 1 }} disabled={busyId === t.id} onPress={() => run(t.id, () => api.put(`/tasks/${t.id}`, { status: 'done' }))} />
                </View>
              )}
            </View>
          );
        }}
      />
    </View>
  );
}
