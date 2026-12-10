import { ActivityIndicator, Alert, Platform, Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { C, s, serif } from './theme';
import { GEO, fmtDist } from './format';

export function Btn({ title, onPress, kind = 'gold', icon, busy, disabled, style }) {
  const bg = kind === 'gold' ? s.btnGold : kind === 'dark' ? s.btnDark : s.btnLine;
  const fg = kind === 'dark' ? C.gold : C.ink;
  return (
    <Pressable onPress={onPress} disabled={disabled || busy} accessibilityRole="button" accessibilityLabel={title}
      style={({ pressed }) => [s.btn, bg, { opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <MaterialIcons name={icon} size={20} color={fg} /> : null}
      <Text style={[s.btnText, { color: fg }]}>{title}</Text>
    </Pressable>
  );
}

export function GeoTag({ status, distance, prefix }) {
  if (!status) return null;
  const g = GEO[status] || GEO.unknown;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: g.bg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' }}>
      <MaterialIcons name="place" size={13} color={g.fg} />
      <Text style={{ color: g.fg, fontSize: 12, fontWeight: '600' }}>
        {prefix ? `${prefix} · ` : ''}{g.label}{distance != null && status !== 'inside' ? ` · ${fmtDist(distance)}` : ''}
      </Text>
    </View>
  );
}

const BADGE = {
  pending: [C.warn, C.warnBg], approved: [C.good, C.goodBg], rejected: [C.crit, C.critBg], cancelled: [C.muted, '#f1eee8'],
  todo: [C.muted, '#f1eee8'], in_progress: [C.goldInk, C.goldSoft], done: [C.good, C.goodBg],
  high: [C.crit, C.critBg], medium: [C.warn, C.warnBg], low: [C.muted, '#f1eee8'],
};
const BADGE_LABEL = { in_progress: 'In progress', todo: 'To do' };

export function Badge({ status, label }) {
  const [fg, bg] = BADGE[status] || [C.muted, '#f1eee8'];
  const text = label || BADGE_LABEL[status] || (status ? status[0].toUpperCase() + status.slice(1) : '');
  return <Text style={{ color: fg, backgroundColor: bg, fontSize: 12, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden', alignSelf: 'flex-start' }}>{text}</Text>;
}

export const ErrorText = ({ error }) => (error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null);

export function Header({ title, sub, below, right }) {
  return (
    <View style={{ backgroundColor: C.ink, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 18, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
      <View style={{ flex: 1 }}>
        {sub ? <Text style={{ color: C.gold, fontSize: 11, letterSpacing: 1.6, fontWeight: '700', textTransform: 'uppercase' }}>{sub}</Text> : null}
        <Text style={{ color: '#fff', fontFamily: serif, fontSize: 24, marginTop: 2 }}>{title}</Text>
        {below ? <Text style={{ color: '#cfc8bb', fontSize: 13, marginTop: 2 }}>{below}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Empty({ children }) {
  return <Text style={[s.muted, { textAlign: 'center', paddingVertical: 24 }]}>{children}</Text>;
}

/** Segmented choice: options = [[value, label], ...] */
export function Segment({ options, value, onChange }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: '#ece7dd', borderRadius: 10, padding: 3 }} accessibilityRole="tablist">
      {options.map(([v, l]) => (
        <Pressable key={v} onPress={() => onChange(v)} accessibilityRole="tab" accessibilityState={{ selected: value === v }}
          style={{ flex: 1, paddingVertical: 9, borderRadius: 8, alignItems: 'center', backgroundColor: value === v ? '#fff' : 'transparent' }}>
          <Text style={{ fontWeight: value === v ? '700' : '500', color: value === v ? C.text : C.muted, fontSize: 14 }}>{l}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Yes / no question that works on the phone (Alert) and in the browser preview (confirm). Resolves true / false. */
export function ask(title, message, okText = 'OK', destructive = false) {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(message ? `${title}\n\n${message}` : title));
  return new Promise((resolve) => Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
    { text: okText, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}
