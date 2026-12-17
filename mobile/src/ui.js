import { ActivityIndicator, Alert, Platform, Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { C, s, serif, shadow, F } from './theme';
import { GEO, fmtDist } from './format';

export function Btn({ title, onPress, kind = 'gold', icon, busy, disabled, style }) {
  const bg = kind === 'gold' ? s.btnGold : kind === 'dark' ? s.btnDark : s.btnLine;
  const fg = kind === 'dark' ? '#fff' : C.ink;
  const iconColor = kind === 'dark' ? C.goldLight : C.ink;
  return (
    <Pressable onPress={onPress} disabled={disabled || busy} accessibilityRole="button" accessibilityLabel={title}
      style={({ pressed }) => [s.btn, bg, { opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <MaterialIcons name={icon} size={20} color={iconColor} /> : null}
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
      <Text style={{ color: g.fg, fontSize: 12, fontFamily: F.semi }}>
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
  return <Text style={{ color: fg, backgroundColor: bg, fontSize: 12, fontFamily: F.semi, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden', alignSelf: 'flex-start' }}>{text}</Text>;
}

export const ErrorText = ({ error }) => (error ? <Text style={s.error} accessibilityRole="alert">{error}</Text> : null);

export function Header({ title, sub, below, right, onBack }) {
  return (
    <View style={{ backgroundColor: 'transparent', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      {onBack ? <RoundBtn icon="arrow-back" label="Back" onPress={onBack} /> : null}
      <View style={{ flex: 1 }}>
        {sub ? <Text style={{ color: C.goldInk, fontSize: 11, letterSpacing: 1.6, fontFamily: F.bold, textTransform: 'uppercase' }}>{sub}</Text> : null}
        <Text style={{ color: C.ink, fontFamily: serif, fontSize: 30, marginTop: 2 }}>{title}</Text>
        {below ? <Text style={{ color: C.muted, fontSize: 13, marginTop: 2, fontFamily: F.regular }}>{below}</Text> : null}
      </View>
      {right}
    </View>
  );
}

/**
 * Soft colour glow in a screen corner (decoration only). Built from stacked see-through circles,
 * so it needs no gradient library. corner: 'tr' | 'tl' | 'br' | 'bl'.
 */
export function Glow({ corner = 'tr', color = '222,181,82', size = 300, strength = 0.07 }) {
  const pos = { tr: { top: -size / 2, right: -size / 2 }, tl: { top: -size / 2, left: -size / 2 }, br: { bottom: -size / 2, right: -size / 2 }, bl: { bottom: -size / 2, left: -size / 2 } }[corner];
  const rings = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2]; // many faint rings = smoother fade
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: size, height: size, alignItems: 'center', justifyContent: 'center', ...pos }}>
      {rings.map((k) => (
        <View key={k} style={{ position: 'absolute', width: size * k, height: size * k, borderRadius: (size * k) / 2, backgroundColor: `rgba(${color},${strength})` }} />
      ))}
    </View>
  );
}

/** Round white icon button used in headers. */
export function RoundBtn({ icon, onPress, label, dark }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
      style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? C.ink : '#fff', opacity: pressed ? 0.8 : 1 }, shadow, { shadowOpacity: 0.08 }]}>
      <MaterialIcons name={icon} size={22} color={dark ? C.goldLight : C.ink} />
    </Pressable>
  );
}

export function Empty({ children }) {
  return <Text style={[s.muted, { textAlign: 'center', paddingVertical: 24 }]}>{children}</Text>;
}

/** Segmented choice: options = [[value, label], ...] */
export function Segment({ options, value, onChange }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: 'rgba(21,20,18,0.06)', borderRadius: 999, padding: 4 }} accessibilityRole="tablist">
      {options.map(([v, l]) => (
        <Pressable key={v} onPress={() => onChange(v)} accessibilityRole="tab" accessibilityState={{ selected: value === v }}
          style={{ flex: 1, paddingVertical: 9, borderRadius: 999, alignItems: 'center', backgroundColor: value === v ? C.ink : 'transparent' }}>
          <Text style={{ fontFamily: value === v ? F.bold : F.medium, color: value === v ? '#fff' : C.muted, fontSize: 14 }}>{l}</Text>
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
