import { createElement, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { getServer, getToken } from '../api';
import { C, serif } from '../theme';

/**
 * Laptop browser preview only (npm run mobile:web). The phone uses WebModule.js (a native WebView).
 * A browser has no WebView, so the module opens in an iframe. The login token goes in the URL hash
 * (never sent to the server); the website reads it and posts titles / sign-out back to this window.
 */
export default function WebModule({ module, onClose, onSignedOut }) {
  const [title, setTitle] = useState(module.label);
  const [reloadKey, setReloadKey] = useState(0);
  const server = getServer();

  useEffect(() => {
    const onMsg = (e) => {
      if (e.origin !== server) return;
      let msg;
      try { msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
      if (msg?.type === 'title' && msg.title) setTitle(msg.title);
      if (msg?.type === 'logout') onSignedOut();
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [server, onSignedOut]);

  const src = `${server}${module.path}#app_token=${encodeURIComponent(getToken() || '')}`;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ backgroundColor: C.bg, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 10, gap: 4 }}>
        <Pressable onPress={onClose} style={{ padding: 8 }} accessibilityRole="button" accessibilityLabel="Back">
          <MaterialIcons name="arrow-back" size={24} color={C.ink} />
        </Pressable>
        <Text style={{ flex: 1, color: C.ink, fontFamily: serif, fontSize: 22 }} numberOfLines={1}>{title}</Text>
        <Pressable onPress={() => setReloadKey((k) => k + 1)} style={{ padding: 8 }} accessibilityRole="button" accessibilityLabel="Reload">
          <MaterialIcons name="refresh" size={24} color={C.ink} />
        </Pressable>
      </View>
      {createElement('iframe', { key: reloadKey, src, title: module.label, style: { flex: 1, border: 0, width: '100%', height: '100%' } })}
    </View>
  );
}
