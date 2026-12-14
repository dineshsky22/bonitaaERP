import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Linking, Pressable, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import * as Print from 'expo-print';
import { MaterialIcons } from '@expo/vector-icons';
import { getServer, getToken } from '../api';
import { C, s, serif } from '../theme';
import { Btn } from '../ui';
import BarcodeScanner from './BarcodeScanner';

/**
 * Opens a website module inside the app, already signed in with the app's login.
 * The website hides its own sidebar in the app and sends page titles, print and sign-out requests here.
 */
export default function WebModule({ module, onClose, onSignedOut }) {
  const ref = useRef(null);
  const canBack = useRef(false);
  const [title, setTitle] = useState(module.label);
  const [failed, setFailed] = useState(false);
  const [scanning, setScanning] = useState(false);
  const server = getServer();

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (scanning) setScanning(false);
      else if (canBack.current) ref.current?.goBack(); else onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose, scanning]);

  const injected = `window.__BONITAA_APP__ = true;
    try { localStorage.setItem('bonitaa_token', ${JSON.stringify(getToken() || '')}); } catch (e) {}
    true;`;

  const onMessage = async (e) => {
    let msg;
    try { msg = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (msg.type === 'title' && msg.title) setTitle(msg.title);
    if (msg.type === 'logout') onSignedOut();
    if (msg.type === 'scan') setScanning(true); // billing asks for the camera scanner
    if (msg.type === 'print' && msg.html) {
      try { await Print.printAsync({ html: msg.html }); } catch (err) { if (!/cancel/i.test(String(err?.message))) Alert.alert('Could not print', String(err?.message || err)); }
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ backgroundColor: C.ink, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 8, gap: 4 }}>
        <Pressable onPress={() => (canBack.current ? ref.current?.goBack() : onClose())} hitSlop={8} style={{ padding: 8 }} accessibilityRole="button" accessibilityLabel="Back">
          <MaterialIcons name="arrow-back" size={24} color={C.gold} />
        </Pressable>
        <Text style={{ flex: 1, color: '#fff', fontFamily: serif, fontSize: 20 }} numberOfLines={1}>{title}</Text>
        <Pressable onPress={() => { setFailed(false); ref.current?.reload(); }} hitSlop={8} style={{ padding: 8 }} accessibilityRole="button" accessibilityLabel="Reload">
          <MaterialIcons name="refresh" size={24} color="#cfc8bb" />
        </Pressable>
        <Pressable onPress={onClose} hitSlop={8} style={{ padding: 8 }} accessibilityRole="button" accessibilityLabel="Close module">
          <MaterialIcons name="close" size={24} color="#cfc8bb" />
        </Pressable>
      </View>
      {failed ? (
        <View style={[s.pad, { flex: 1, justifyContent: 'center' }]}>
          <Text style={[s.h2, { textAlign: 'center' }]}>Cannot open {module.label}</Text>
          <Text style={[s.muted, { textAlign: 'center' }]}>The ERP server at {server} is not reachable. Check the Wi-Fi or the server address, then try again.</Text>
          <Btn title="Try again" icon="refresh" onPress={() => { setFailed(false); ref.current?.reload(); }} />
        </View>
      ) : null}
      <WebView
        ref={ref}
        style={failed ? { height: 0, flex: 0 } : { flex: 1 }}
        source={{ uri: `${server}${module.path}` }}
        injectedJavaScriptBeforeContentLoaded={injected}
        onMessage={onMessage}
        onNavigationStateChange={(n) => { canBack.current = n.canGoBack; }}
        onShouldStartLoadWithRequest={(req) => {
          if (req.url.startsWith(server) || req.url.startsWith('about:') || req.url.startsWith('blob:') || req.url.startsWith('data:')) return true;
          Linking.openURL(req.url).catch(() => {});
          return false;
        }}
        onError={() => setFailed(true)}
        onHttpError={(e) => { if (e.nativeEvent.statusCode >= 500) setFailed(true); }}
        startInLoadingState
        renderLoading={() => (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
            <ActivityIndicator color={C.goldInk} size="large" />
            <Text style={[s.muted, { marginTop: 10 }]}>Opening {module.label}…</Text>
          </View>
        )}
        javaScriptEnabled
        domStorageEnabled
        geolocationEnabled
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback
        setSupportMultipleWindows={false}
        allowsBackForwardNavigationGestures
        textZoom={100}
      />
      <BarcodeScanner visible={scanning} onClose={() => setScanning(false)}
        onScanned={(code) => {
          setScanning(false);
          // Hand the code to the website's billing screen (client/src/scanner.js).
          ref.current?.injectJavaScript(`window.__bonitaaScanResult && window.__bonitaaScanResult(${JSON.stringify(code)}); true;`);
        }} />
    </View>
  );
}
