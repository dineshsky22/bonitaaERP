import { StyleSheet } from 'react-native';

/** Bonitaa black & gold, same tokens as the website. */
export const C = {
  ink: '#000000',
  ink2: '#232220',
  gold: '#deb552',
  goldInk: '#8a6a1f',
  goldLight: '#deb552',
  goldSoft: '#f6eedc',
  bg: '#f3f1ec',
  soft: '#f7f5f0',
  card: '#ffffff',
  border: '#ece8e0',
  text: '#1d1b18',
  muted: '#6e685d',
  good: '#1f6b33', goodBg: '#e8f3ea',
  warn: '#9a5b0c', warnBg: '#fbf0dc',
  crit: '#a3261b', critBg: '#fbe9e7',
  field: '#44505f', fieldBg: '#eceff3',
};

/** Fonts: Kurale for headings (same as bonitaa.co.in), Inter for text. Loaded in App.js. */
export const F = { regular: 'Inter_400Regular', medium: 'Inter_500Medium', semi: 'Inter_600SemiBold', bold: 'Inter_700Bold' };
export const serif = 'Kurale_400Regular';

/** Soft floating shadow (iOS / web use shadow*, Android uses elevation). */
export const shadow = { shadowColor: '#1e180c', shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 };

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  pad: { padding: 16, gap: 14 },
  card: { backgroundColor: C.card, borderRadius: 24, padding: 18, gap: 10, ...shadow },
  h1: { fontFamily: serif, fontSize: 30, color: C.ink },
  h2: { fontSize: 17, fontFamily: F.bold, color: C.text },
  label: { fontSize: 13, fontFamily: F.semi, color: '#3d3931' },
  muted: { color: C.muted, fontSize: 13, fontFamily: F.regular },
  body: { color: C.text, fontSize: 15, fontFamily: F.regular },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  input: { borderWidth: 1, borderColor: '#e6e1d7', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, backgroundColor: '#fff', color: C.text, fontFamily: F.regular },
  btn: { borderRadius: 999, paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  btnGold: { backgroundColor: '#deb552', shadowColor: '#a98230', shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  btnDark: { backgroundColor: C.ink, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  btnLine: { backgroundColor: '#fff', ...shadow, shadowOpacity: 0.06 },
  btnText: { fontSize: 16, fontFamily: F.bold, color: C.ink },
  error: { backgroundColor: C.critBg, color: C.crit, padding: 12, borderRadius: 16, fontSize: 14, fontFamily: F.regular },
  ok: { backgroundColor: C.goodBg, color: C.good, padding: 12, borderRadius: 16, fontSize: 14, fontFamily: F.regular },
});
