import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import { api } from './api';

/**
 * Live GPS while checked in: every few minutes (set by the admin) the app sends its position to the ERP,
 * or "GPS off" when location is off or unavailable. The server turns long gaps into leave (see server/src/tracking.js).
 *
 * This runs while the app is open (Expo Go and the APK). Background pings while the app is closed need
 * expo-task-manager + Location.startLocationUpdatesAsync in the installed APK; they would call sendPing() too.
 */
export async function sendPing() {
  let body;
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== 'granted') body = { off: true, reason: 'Location permission off' };
    else if (!(await Location.hasServicesEnabledAsync())) body = { off: true, reason: 'Location turned off' };
    else {
      const p = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 20000)),
      ]);
      body = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy ?? 0) };
    }
  } catch {
    body = { off: true, reason: 'No GPS signal' };
  }
  return api.post('/hr/attendance/ping', body);
}

/** Keeps pinging while the user is checked in. Returns the latest server answer for the Today screen. */
export function useGpsTracking(user) {
  const [state, setState] = useState(null); // { tracking, status, lost_minutes, gps_leave, limit_min, at }
  const timer = useRef(null);
  const everyMin = useRef(5);

  useEffect(() => {
    if (!user) return undefined;
    let stopped = false;
    const run = async () => {
      clearTimeout(timer.current);
      try {
        const r = await sendPing();
        if (stopped) return;
        if (r.every_min) everyMin.current = r.every_min;
        setState({ ...r, at: new Date() });
      } catch { /* offline: try again next round */ }
      if (!stopped) timer.current = setTimeout(run, everyMin.current * 60000);
    };
    run();
    // Ping as soon as the app comes back to the foreground.
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') run(); });
    return () => { stopped = true; clearTimeout(timer.current); sub.remove(); };
  }, [user]);

  return { state, pingNow: async () => { try { const r = await sendPing(); setState({ ...r, at: new Date() }); } catch { /* ignore */ } } };
}
