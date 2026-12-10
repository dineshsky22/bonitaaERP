/** Phone / browser GPS for check-in. Resolves to { lat, lng, accuracy } or null when location is off or unavailable. */
export function getCoords(timeout = 8000) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout, maximumAge: 30000 },
    );
  });
}

export const fmtDist = (m) => (m == null ? '' : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

export const GEO_LABEL = { inside: 'At clinic', outside: 'Outside', field: 'Field staff', unknown: 'No GPS' };
