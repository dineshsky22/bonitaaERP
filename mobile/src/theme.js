import { Platform, StyleSheet } from 'react-native';

/** Bonitaa black & gold, same tokens as the website. */
export const C = {
  ink: '#161616',
  ink2: '#232220',
  gold: '#c09640',
  goldInk: '#8f6a24',
  goldSoft: '#f7efdc',
  bg: '#f6f3ee',
  card: '#ffffff',
  border: '#e7e2d9',
  text: '#1d1b18',
  muted: '#6e685d',
  good: '#1f6b33', goodBg: '#e8f3ea',
  warn: '#9a5b0c', warnBg: '#fbf0dc',
  crit: '#a3261b', critBg: '#fbe9e7',
  field: '#44505f', fieldBg: '#eceff3',
};

export const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'serif' });

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  pad: { padding: 16, gap: 14 },
  card: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, padding: 16, gap: 10 },
  h1: { fontFamily: serif, fontSize: 26, color: C.text },
  h2: { fontSize: 17, fontWeight: '700', color: C.text },
  label: { fontSize: 13, fontWeight: '600', color: '#3d3931' },
  muted: { color: C.muted, fontSize: 13 },
  body: { color: C.text, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  input: { borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, backgroundColor: '#fff', color: C.text },
  btn: { borderRadius: 12, paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  btnGold: { backgroundColor: C.gold },
  btnDark: { backgroundColor: C.ink },
  btnLine: { borderWidth: 1, borderColor: C.border, backgroundColor: '#fff' },
  btnText: { fontSize: 16, fontWeight: '700', color: C.ink },
  error: { backgroundColor: C.critBg, color: C.crit, padding: 12, borderRadius: 10, fontSize: 14 },
  ok: { backgroundColor: C.goodBg, color: C.good, padding: 12, borderRadius: 10, fontSize: 14 },
});
