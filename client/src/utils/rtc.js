import api from '../api/axios';

// Used only if the server cannot be reached for ICE settings.
const FALLBACK = {
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }],
  iceTransportPolicy: 'all',
};

let cached = null;
let cachedUntil = 0;

/**
 * RTCPeerConnection config from the server: STUN plus, when configured, TURN
 * credentials that are minted per user and expire (never baked into the bundle).
 */
export async function loadRtcConfig() {
  if (cached && Date.now() < cachedUntil) return cached;
  try {
    const { data } = await api.get('/rtc/ice-servers');
    cached = {
      iceServers: Array.isArray(data.iceServers) && data.iceServers.length ? data.iceServers : FALLBACK.iceServers,
      iceTransportPolicy: data.iceTransportPolicy === 'relay' ? 'relay' : 'all',
    };
    // Re-fetch well before the TURN credentials expire.
    cachedUntil = Date.now() + Math.max(60, Number(data.ttlSeconds) || 3600) * 500;
    return cached;
  } catch {
    return FALLBACK;
  }
}
