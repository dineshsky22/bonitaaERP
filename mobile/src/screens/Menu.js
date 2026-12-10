import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { C, s } from '../theme';
import { Empty, Header } from '../ui';
import { modulesFor } from '../modules';

export default function Menu({ user, onOpen }) {
  const [q, setQ] = useState('');
  const groups = useMemo(() => modulesFor(user), [user]);
  const shown = groups
    .map((g) => ({ ...g, items: g.items.filter((m) => !q || m.label.toLowerCase().includes(q.toLowerCase())) }))
    .filter((g) => g.items.length);
  const count = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <View style={s.screen}>
      <Header sub={`${count} modules`} title="All modules" />
      <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
        <View style={[s.input, { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 }]}>
          <MaterialIcons name="search" size={20} color={C.muted} />
          <TextInput value={q} onChangeText={setQ} placeholder="Search modules" style={{ flex: 1, fontSize: 16, paddingVertical: 8, color: C.text }} accessibilityLabel="Search modules" />
        </View>
        {shown.length === 0 && <Empty>No module matches “{q}”.</Empty>}
        {shown.map((g) => (
          <View key={g.group} style={{ gap: 8 }}>
            <Text style={{ fontSize: 11, letterSpacing: 1.4, fontWeight: '700', color: C.goldInk, textTransform: 'uppercase', marginTop: 4 }}>{g.group}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {g.items.map((m) => (
                <Pressable key={m.path} onPress={() => onOpen(m)} accessibilityRole="button" accessibilityLabel={m.label}
                  style={({ pressed }) => [{ width: '48%', flexGrow: 1, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 14, gap: 10, minHeight: 92 }, pressed && { borderColor: C.gold, backgroundColor: '#fffcf5' }]}>
                  <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: C.goldSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <MaterialIcons name={m.icon} size={21} color={C.goldInk} />
                  </View>
                  <Text style={{ fontSize: 14.5, fontWeight: '600', color: C.text }} numberOfLines={2}>{m.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
