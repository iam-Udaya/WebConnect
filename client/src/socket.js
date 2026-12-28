import { io } from 'socket.io-client';
import { getAccessToken, onAccessToken, refreshAccessToken, endSession } from './api/axios';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';

let socket = null;
let unsubscribeToken = null;

// Live connection status for the UI: 'connecting' | 'connected' | 'reconnecting' | 'offline'.
let status = 'offline';
const statusListeners = new Set();
const setStatus = (next) => {
  status = next;
  statusListeners.forEach((fn) => fn(status));
};
export const getSocketStatus = () => status;
export const onSocketStatus = (fn) => {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
};

export const getSocket = () => socket;

const isAuthError = (err) => /authentication error/i.test(err?.message || '');

/** Gets a fresh access token, then reconnects. Ends the session if that fails. */
async function renewAndReconnect() {
  try {
    await refreshAccessToken();
    if (!socket) return;
    if (socket.connected) {
      // auth_expired arrives just before the server closes the connection.
      socket.once('disconnect', () => socket?.connect());
    } else {
      socket.connect();
    }
  } catch {
    // refreshAccessToken already ended the session on a 401; otherwise retry later.
    setStatus('reconnecting');
  }
}

export const connectSocket = () => {
  if (socket) return socket;

  socket = io(SOCKET_URL, {
    // Read on every (re)connect attempt, so reconnects always use the current token.
    auth: (cb) => cb({ token: getAccessToken() }),
    // WebSocket first; fall back to long-polling where proxies block WebSockets.
    transports: ['websocket', 'polling'],
    tryAllTransports: true,
    autoConnect: true,
  });
  setStatus('connecting');

  socket.on('connect', () => setStatus('connected'));

  socket.on('disconnect', (reason) => {
    // 'io server disconnect' / 'io client disconnect' do not auto-reconnect.
    setStatus(reason === 'io client disconnect' ? 'offline' : 'reconnecting');
  });

  socket.on('connect_error', (err) => {
    setStatus('reconnecting');
    if (isAuthError(err)) {
      // Expired/revoked token at handshake: socket.io will not retry on its own.
      renewAndReconnect();
    }
  });

  // The server dropped us because the token expired without a reauth.
  socket.on('auth_expired', () => {
    renewAndReconnect();
  });

  // Logged out (this device or everywhere) or the session was revoked.
  socket.on('session_ended', ({ reason } = {}) => {
    endSession(reason || 'revoked');
  });

  // Each new access token is handed to the live socket so it stays authenticated.
  unsubscribeToken = onAccessToken((token) => {
    if (token && socket?.connected) socket.emit('reauth', { token });
  });

  return socket;
};

export const disconnectSocket = () => {
  if (unsubscribeToken) unsubscribeToken();
  unsubscribeToken = null;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  setStatus('offline');
};
