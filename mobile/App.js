import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { api, loadSession, setSignedOutHandler, setToken } from './src/api';
import { C } from './src/theme';
import Login from './src/screens/Login';
import Today from './src/screens/Today';
import Attendance from './src/screens/Attendance';
import Leave from './src/screens/Leave';
import Tasks from './src/screens/Tasks';
import Menu from './src/screens/Menu';
import WebModule from './src/screens/WebModule';
import { useGpsTracking } from './src/tracking';

const TABS = [
  ['today', 'Today', 'home'],
  ['attendance', 'Attendance', 'event-note'],
  ['leave', 'Leave', 'beach-access'],
  ['tasks', 'Tasks', 'assignment'],
  ['menu', 'Menu', 'apps'],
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
    return <View style={{ flex: 1, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.gold} size="large" /></View>;
  }
  if (!user) return <><StatusBar style="light" /><Login onLogin={setUser} /></>;

  return (
    <View style={{ flex: 1, backgroundColor: C.ink, paddingTop: insets.top }}>
      <StatusBar style="light" />
      {module ? (
        <View style={{ flex: 1, paddingBottom: insets.bottom, backgroundColor: C.bg }}>
          <WebModule key={module.path} module={module} onClose={() => setModule(null)} onSignedOut={logout} />
        </View>
      ) : (
        <>
          <View style={{ flex: 1 }}>
            {tab === 'today' && <Today user={user} onLogout={logout} goTo={setTab} openModule={setModule} gps={gps} />}
            {tab === 'attendance' && <Attendance />}
            {tab === 'leave' && <Leave />}
            {tab === 'tasks' && <Tasks />}
            {tab === 'menu' && <Menu user={user} onOpen={setModule} />}
          </View>
          <View style={{ flexDirection: 'row', backgroundColor: C.ink, paddingBottom: Math.max(insets.bottom, 8), paddingTop: 8, borderTopWidth: 1, borderTopColor: '#2c2a26' }} accessibilityRole="tablist">
            {TABS.map(([key, label, icon]) => {
              const on = tab === key;
              return (
                <Pressable key={key} onPress={() => setTab(key)} style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 4 }}
                  accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label}>
                  <MaterialIcons name={icon} size={24} color={on ? C.gold : '#8a8579'} />
                  <Text style={{ fontSize: 11, color: on ? C.gold : '#8a8579', fontWeight: on ? '700' : '500' }}>{label}</Text>
                </Pressable>
              );
            })}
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
      <View style={{ width: 400, height: h, borderRadius: 36, borderWidth: 10, borderColor: '#111', overflow: 'hidden', backgroundColor: C.ink,
        shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 30, shadowOffset: { width: 0, height: 12 } }}>
        {children}
      </View>
    </View>
  );
}

export default function App() {
  return <SafeAreaProvider><PhoneFrame><Shell /></PhoneFrame></SafeAreaProvider>;
}
