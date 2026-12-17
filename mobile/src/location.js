import * as Location from 'expo-location';

/** Ask for permission and read the phone's GPS. Returns { lat, lng, accuracy } or throws a friendly message. */
export async function readPosition() {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') throw new Error('Location permission is off. Allow location for Bonitaa ERP in phone settings to check in.');
  if (!(await Location.hasServicesEnabledAsync())) throw new Error('Location (GPS) is turned off. Turn it on from the quick settings and try again.');
  const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy ?? 0) };
}
