import { useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { C, s, serif, shadow, F } from '../theme';
import { Empty } from '../ui';
import { modulesFor } from '../modules';

/** Small gold diamond, the bullet used before section titles on bonitaa.co.in. */
const Diamond = () => <View style={{ width: 7, height: 7, backgroundColor: C.gold, transform: [{ rotate: '45deg' }] }} />;

export default function Menu({ user, onOpen }) {
  const [q, setQ] = useState('');
  const groups = useMemo(() => modulesFor(user), [user]);
  const shown = groups
    .map((g) => ({ ...g, items: g.items.filter((m) => !q || m.label.toLowerCase().includes(q.toLowerCase())) }))
    .filter((g) => g.items.length);
  const count = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 18 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

        {/* Black brand card with the logo, like the website header */}
        <View style={[{ backgroundColor: C.ink, borderRadius: 28, padding: 20, gap: 16, overflow: 'hidden' }, shadow, { shadowOpacity: 0.25 }]}>
          <View style={{ position: 'absolute', right: -40, top: -40, width: 150, height: 150, borderRadius: 75, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }} />
          <View style={{ position: 'absolute', right: -15, top: -15, width: 100, height: 100, borderRadius: 50, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }} />
          <View style={s.between}>
            <Image source={require('../../assets/bonitaa-logo.png')} style={{ width: 150, height: 43 }} resizeMode="contain" accessibilityLabel="Bonitaa" />
            <View style={{ borderWidth: 1, borderColor: 'rgba(222,181,82,0.45)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
              <Text style={{ color: C.gold, fontSize: 11, letterSpacing: 1.5, fontFamily: F.bold }}>{count} MODULES</Text>
            </View>
          </View>
          <View>
            <Text style={{ color: '#fff', fontFamily: serif, fontSize: 30 }}>All modules</Text>
            <Text style={{ color: '#bdb6a9', fontSize: 13, fontFamily: F.regular, marginTop: 2 }}>Open any part of the clinic ERP</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 999, paddingHorizontal: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.10)' }}>
            <MaterialIcons name="search" size={20} color={C.gold} />
            <TextInput value={q} onChangeText={setQ} placeholder="Search modules" placeholderTextColor="#8f887c"
              style={{ flex: 1, fontSize: 15, paddingVertical: 12, color: '#fff', fontFamily: F.regular, outlineStyle: 'none' }} accessibilityLabel="Search modules" />
            {q ? <Pressable onPress={() => setQ('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search"><MaterialIcons name="close" size={18} color="#bdb6a9" /></Pressable> : null}
          </View>
        </View>

        {shown.length === 0 && <Empty>No module matches “{q}”.</Empty>}
        {shown.map((g) => (
          <View key={g.group} style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
              <Diamond />
              <Text style={{ fontSize: 11.5, letterSpacing: 1.6, fontFamily: F.bold, color: C.text, textTransform: 'uppercase' }}>{g.group}</Text>
              <Text style={{ fontSize: 12, color: C.muted, fontFamily: F.regular }}>· {g.items.length}</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {g.items.map((m) => (
                <Pressable key={m.path} onPress={() => onOpen(m)} accessibilityRole="button" accessibilityLabel={m.label}
                  style={({ pressed }) => [{ width: '48%', flexGrow: 1, height: 118, backgroundColor: '#fff', borderRadius: 22, padding: 14, justifyContent: 'space-between', borderWidth: 1, borderColor: '#f1ede5' }, shadow, { shadowOpacity: 0.06 }, pressed && { backgroundColor: '#fffaf0', borderColor: C.gold, transform: [{ scale: 0.98 }] }]}>
                  <View style={s.between}>
                    <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}>
                      <MaterialIcons name={m.icon} size={21} color={C.gold} />
                    </View>
                    <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.soft, alignItems: 'center', justifyContent: 'center' }}>
                      <MaterialIcons name="arrow-outward" size={16} color={C.goldInk} />
                    </View>
                  </View>
                  <Text style={{ fontSize: 14.5, fontFamily: F.semi, color: C.text, lineHeight: 19 }} numberOfLines={2}>{m.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
