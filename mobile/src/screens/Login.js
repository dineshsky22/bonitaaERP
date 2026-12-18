import { useEffect, useRef, useState } from 'react';
import { Image, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, getServer, setServer, setToken } from '../api';
import { C, s, F, serif } from '../theme';
import { Btn, ErrorText, Glow } from '../ui';

const RINGS = [44, 88, 132, 176];

export default function Login({ onLogin }) {
  const insets = useSafeAreaInsets();
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServerText] = useState(getServer());
  // No server known yet (a build made without one): ask for it straight away.
  const [showServer, setShowServer] = useState(!getServer());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPw, setShowPw] = useState(false);
  // Android draws the app under the keyboard (edge-to-edge), so keep the typed field visible ourselves:
  // track the keyboard height, pad the page by it and scroll the focused field into view.
  const [kb, setKb] = useState(0);
  const scrollRef = useRef(null);
  const pwRef = useRef(null);
  const fieldY = useRef({});
  const focused = useRef(null);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKb(e.endCoordinates?.height || 0));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const reveal = (key) => {
    focused.current = key;
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, (fieldY.current.form ?? 0) + (fieldY.current[key] ?? 0) - 24), animated: true }), 250);
  };
  useEffect(() => { if (kb && focused.current) reveal(focused.current); }, [kb]);

  const submit = async () => {
    if (!server.trim()) { setShowServer(true); return setError('Enter the ERP server address.'); }
    if (!id.trim() || !password) return setError('Enter your login ID and password.');
    setBusy(true); setError('');
    try {
      await setServer(server);
      const { token, user } = await api.post('/auth/login', { email: id.trim(), password });
      await setToken(token);
      onLogin(user);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Glow corner="tr" size={360} strength={0.045} />
      <Glow corner="bl" color="150,175,140" size={380} strength={0.04} />
      <ScrollView ref={scrollRef} contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 + (Platform.OS === 'android' ? kb : 0) }} keyboardShouldPersistTaps="handled">
        {/* Same black panel as the website sign-in: rings top left, gold hexagon bottom right. */}
        <View style={{ paddingHorizontal: 24, paddingTop: kb ? 18 : 40, paddingBottom: kb ? 18 : 36, marginHorizontal: 16, marginBottom: 8, borderRadius: 32, backgroundColor: C.ink, overflow: 'hidden' }}>
          {RINGS.map((d) => (
            <View key={d} pointerEvents="none" style={{ position: 'absolute', left: 24 - d / 2, top: 24 - d / 2, width: d, height: d, borderRadius: d / 2, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' }} />
          ))}
          {kb ? null : <Image source={require('../../assets/gold-hexagon.png')} style={{ position: 'absolute', right: -76, bottom: -90, width: 170, height: 170, opacity: 0.9 }} resizeMode="contain" accessible={false} />}
          <Image source={require('../../assets/bonitaa-logo.png')} style={kb ? { width: 170, height: 48 } : { width: 212, height: 60 }} resizeMode="contain" accessibilityLabel="Bonitaa Skin & Hair Care" />
          {kb ? null : (
            <>
              <Text style={{ color: C.gold, fontSize: 32, marginTop: 22, fontFamily: serif }}>Clinic ERP</Text>
              <Text style={{ color: '#e8e4dc', fontSize: 14, lineHeight: 21, marginTop: 4, maxWidth: 190, fontFamily: F.regular }}>Leads, patients, billing, staff, machines and CCTV in one place.</Text>
            </>
          )}
        </View>

        <View style={{ flexGrow: 1, padding: 24, gap: 14 }} onLayout={(e) => { fieldY.current.form = e.nativeEvent.layout.y; }}>
          <Text style={s.h1}>Sign in</Text>
          <Text style={s.muted}>Use your clinic staff account.</Text>
          <View style={{ gap: 6 }} onLayout={(e) => { fieldY.current.id = e.nativeEvent.layout.y; }}>
            <Text style={s.label}>Login ID</Text>
            <TextInput style={s.input} value={id} onChangeText={setId} onFocus={() => reveal('id')} autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username"
              returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => pwRef.current?.focus()} accessibilityLabel="Login ID" />
          </View>
          <View style={{ gap: 6 }} onLayout={(e) => { fieldY.current.pw = e.nativeEvent.layout.y; }}>
            <Text style={s.label}>Password</Text>
            <View style={[s.input, { flexDirection: 'row', alignItems: 'center', paddingVertical: 0, paddingRight: 6 }]}>
              <TextInput ref={pwRef} style={{ flex: 1, fontSize: 16, paddingVertical: 12, color: C.text, fontFamily: F.regular }} value={password} onChangeText={setPassword} onFocus={() => reveal('pw')}
                secureTextEntry={!showPw} autoCapitalize="none" autoCorrect={false} autoComplete="password" textContentType="password" returnKeyType="go" onSubmitEditing={submit} accessibilityLabel="Password" />
              <Pressable onPress={() => setShowPw(!showPw)} hitSlop={10} style={{ padding: 8 }} accessibilityRole="button" accessibilityLabel={showPw ? 'Hide password' : 'Show password'}>
                <MaterialIcons name={showPw ? 'visibility-off' : 'visibility'} size={22} color={C.muted} />
              </Pressable>
            </View>
          </View>
          <ErrorText error={error} />
          <Btn title="Sign in" icon="login" kind="dark" onPress={submit} busy={busy} />

          <Pressable onPress={() => setShowServer(!showServer)} accessibilityRole="button" style={{ paddingVertical: 8 }}>
            <Text style={[s.muted, { textAlign: 'center' }]}>Server: {!server ? 'not set' : getServer() === server ? server : `${server} (not saved)`} · {showServer ? 'hide' : 'change'}</Text>
          </Pressable>
          {showServer && (
            <View style={{ gap: 6 }}>
              <Text style={s.label}>ERP server address</Text>
              <TextInput style={s.input} value={server} onChangeText={setServerText} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://erp.example.com" accessibilityLabel="ERP server address" />
              <Text style={s.muted}>The computer or server running Bonitaa ERP. Saved when you sign in.</Text>
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
