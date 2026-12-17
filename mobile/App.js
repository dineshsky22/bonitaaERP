import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { api, loadSession, setSignedOutHandler, setToken } from './src/api';
import { C, shadow, F } from './src/theme';
import Login from './src/screens/Login';
import Today from './src/screens/Today';
import Me from './src/screens/Me';
import Tasks from './src/screens/Tasks';
import Menu from './src/screens/Menu';
import WebModule from './src/screens/WebModule';
import { useGpsTracking } from './src/tracking';
import { useFonts } from 'expo-font';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { Kurale_400Regular } from '@expo-google-fonts/kurale/400Regular';

// Work first: Home shows today's work; attendance and leave sit under "Me".
const TABS = [
  ['today', 'Home', 'home'],
  ['tasks', 'Tasks', 'assignment'],
  ['menu', 'Modules', 'apps'],
  ['me', 'Me', 'person'],
];

function Shell() {
  const insets = useSafeAreaInsets();
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState('today');
  const [module, setModule] = useState(null); // website module open inside the app
  const gps = useGpsTracking(user); // live GPS pings while checked in

  const signedOut = useCallback(() => { setUser(null); setModule(null); setTab('today'); }, []);

  useEffect(() => {
    setSignedOutHandler(signedOut);
    (async () => {
      const { token } = await loadSession();
      if (token) { try { setUser(await api.get('/auth/me')); } catch { /* signed out or server unreachable: show login */ } }
      setBooting(false);
    })();
  }, [signedOut]);

  // Android back: from another tab go to Today; on Today let Android close the app. (Modules handle back themselves.)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!user || module) return false;
      if (tab !== 'today') { setTab('today'); return true; }
      return false;
    });
    return () => sub.remove();
  }, [user, module, tab]);

  const logout = async () => { await setToken(null); signedOut(); };

  if (booting) {
    return <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.gold} size="large" /></View>;
  }
  if (!user) return <><StatusBar style="dark" /><Login onLogin={setUser} /></>;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top }}>
      <StatusBar style="dark" />
      {module ? (
        <View style={{ flex: 1, paddingBottom: insets.bottom, backgroundColor: C.bg }}>
          <WebModule key={module.path} module={module} onClose={() => setModule(null)} onSignedOut={logout} />
        </View>
      ) : (
        <>
          <View style={{ flex: 1 }}>
            {tab === 'today' && <Today user={user} goTo={setTab} openModule={setModule} gps={gps} />}
            {tab === 'me' && <Me user={user} onLogout={logout} />}
            {tab === 'tasks' && <Tasks />}
            {tab === 'menu' && <Menu user={user} onOpen={setModule} />}
          </View>
          {/* Floating pill tab bar: the active tab grows into a gold pill with its label */}
          <View style={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: Math.max(insets.bottom, 12), backgroundColor: C.bg }}>
            <View style={[{ flexDirection: 'row', alignItems: 'center', backgroundColor: C.ink, borderRadius: 999, padding: 6, gap: 4 }, shadow, { shadowOpacity: 0.3, elevation: 8 }]} accessibilityRole="tablist">
              {TABS.map(([key, label, icon]) => {
                const on = tab === key;
                return (
                  <Pressable key={key} onPress={() => setTab(key)}
                    style={{ flex: on ? 2.2 : 1, height: 48, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: on ? '#deb552' : 'transparent' }}
                    accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label}>
                    <MaterialIcons name={icon} size={22} color={on ? C.ink : '#a39c90'} />
                    {on ? <Text style={{ fontSize: 13, color: C.ink, fontFamily: F.bold }} numberOfLines={1}>{label}</Text> : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        </>
      )}
    </View>
  );
}

// Laptop preview only: show the app inside a phone-sized frame instead of stretching across the screen.
function PhoneFrame({ children }) {
  const { width, height } = useWindowDimensions();
  if (Platform.OS !== 'web' || width < 600) return children;
  const h = Math.min(860, height - 32);
  return (
    <View style={{ flex: 1, backgroundColor: '#e9e5dc', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 400, height: h, borderRadius: 36, borderWidth: 10, borderColor: '#111', overflow: 'hidden', backgroundColor: C.bg,
        shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 30, shadowOffset: { width: 0, height: 12 } }}>
        {children}
      </View>
    </View>
  );
}

export default function App() {
  // Website fonts: Kurale (headings) and Inter (text). Draw nothing until they are ready so text does not jump.
  const [fontsReady, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Kurale_400Regular });
  if (!fontsReady && !fontError) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return <SafeAreaProvider><PhoneFrame><Shell /></PhoneFrame></SafeAreaProvider>;
}
