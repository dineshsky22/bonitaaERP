import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, getServer, setServer, setToken } from '../api';
import { C, s, serif } from '../theme';
import { Btn, ErrorText } from '../ui';

export default function Login({ onLogin }) {
  const insets = useSafeAreaInsets();
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServerText] = useState(getServer());
  const [showServer, setShowServer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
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
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.ink }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }} keyboardShouldPersistTaps="handled">
        <View style={{ alignItems: 'center', paddingHorizontal: 24, marginBottom: 32 }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: C.gold, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.gold, fontFamily: serif, fontSize: 34, marginTop: -4 }}>b</Text>
          </View>
          <Text style={{ color: C.gold, fontFamily: serif, fontSize: 34, marginTop: 12 }}>bonitaa</Text>
          <Text style={{ color: '#cfc8bb', fontSize: 13, letterSpacing: 1.5 }}>SKIN & HAIR CLINIC · STAFF</Text>
        </View>

        <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, flexGrow: 1, padding: 24, gap: 14 }}>
          <Text style={s.h1}>Sign in</Text>
          <Text style={s.muted}>Use the login ID and password the clinic admin gave you.</Text>
          <View style={{ gap: 6 }}>
            <Text style={s.label}>Login ID</Text>
            <TextInput style={s.input} value={id} onChangeText={setId} autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" returnKeyType="next" accessibilityLabel="Login ID" />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={s.label}>Password</Text>
            <TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" textContentType="password" returnKeyType="go" onSubmitEditing={submit} accessibilityLabel="Password" />
          </View>
          <ErrorText error={error} />
          <Btn title="Sign in" icon="login" onPress={submit} busy={busy} />

          <Pressable onPress={() => setShowServer(!showServer)} accessibilityRole="button" style={{ paddingVertical: 8 }}>
            <Text style={[s.muted, { textAlign: 'center' }]}>Server: {getServer() === server ? server : `${server} (not saved)`} · {showServer ? 'hide' : 'change'}</Text>
          </Pressable>
          {showServer && (
            <View style={{ gap: 6 }}>
              <Text style={s.label}>ERP server address</Text>
              <TextInput style={s.input} value={server} onChangeText={setServerText} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.1.14:4600" accessibilityLabel="ERP server address" />
              <Text style={s.muted}>The computer or server running Bonitaa ERP. Saved when you sign in.</Text>
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
