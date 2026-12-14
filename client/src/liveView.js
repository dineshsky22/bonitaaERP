import { api } from './api.js';

/**
 * Play one live camera over WebRTC. The ERP checks permission and location, then passes our offer to go2rtc
 * on the clinic PC; the video and audio then come straight from go2rtc.
 * withAudio: ask for sound (only allowed where the room's microphone is switched on).
 * Returns a stop() function.
 */
export async function playLive(video, cameraId, { withAudio = false, coords = null, onState } = {}) {
  const pc = new RTCPeerConnection({ iceServers: [] }); // same network as the clinic PC: no STUN/TURN needed
  let stopped = false;
  const stop = () => { stopped = true; pc.close(); if (video) video.srcObject = null; };
  try {
    pc.addTransceiver('video', { direction: 'recvonly' });
    if (withAudio) pc.addTransceiver('audio', { direction: 'recvonly' });
    const stream = new MediaStream();
    pc.ontrack = (e) => { stream.addTrack(e.track); video.srcObject = stream; };
    pc.onconnectionstatechange = () => onState?.(pc.connectionState);

    await pc.setLocalDescription(await pc.createOffer());
    await iceGathered(pc);
    if (stopped) return stop;
    const { sdp } = await api.post(`/monitoring/live/${cameraId}/webrtc`, { sdp: pc.localDescription.sdp, ...(coords || {}) });
    if (stopped) return stop;
    await pc.setRemoteDescription({ type: 'answer', sdp }).catch(() => { throw new Error('The camera server sent an answer the browser could not use. Check go2rtc on the clinic PC.'); });
  } catch (e) {
    stop();
    // Browser WebRTC errors are technical; ERP errors (permission, location, go2rtc down) are already readable.
    throw e instanceof DOMException ? new Error('This browser could not start the live video.') : e;
  }
  return stop;
}

function iceGathered(pc, ms = 1500) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(t); resolve(); }
    });
  });
}

/** Phone / browser position for the location rule; null when not available or refused. */
export function currentPosition(timeout = 6000) {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout, maximumAge: 60000 },
    );
  });
}
