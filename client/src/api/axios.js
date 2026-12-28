import axios from 'axios';

/**
 * Auth model:
 *  - The access token (15 min) lives ONLY in this module's memory: never in
 *    localStorage, so an injected script cannot lift a long-lived credential.
 *  - The refresh token is an httpOnly cookie the browser sends to /api/auth/*;
 *    JavaScript cannot read it. On boot and before expiry we exchange it for a
 *    new access token.
 */
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  withCredentials: true, // the refresh cookie must travel to /api/auth/*
});

let accessToken = null;
let refreshTimer = null;
let refreshInFlight = null;
const tokenListeners = new Set();
const sessionEndListeners = new Set();

export const getAccessToken = () => accessToken;

/** Subscribe to access-token changes (the socket re-authenticates with each new one). */
export const onAccessToken = (fn) => {
  tokenListeners.add(fn);
  return () => tokenListeners.delete(fn);
};

/** Subscribe to "the session is over" (refresh failed, logged out elsewhere, revoked). */
export const onSessionEnded = (fn) => {
  sessionEndListeners.add(fn);
  return () => sessionEndListeners.delete(fn);
};

const expiryOf = (token) => {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')));
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
};

export function setAccessToken(token) {
  accessToken = token || null;
  clearTimeout(refreshTimer);
  if (accessToken) {
    const exp = expiryOf(accessToken);
    if (exp) {
      // Renew a minute before expiry (at least 10s from now).
      const delay = Math.max(10_000, exp - Date.now() - 60_000);
      refreshTimer = setTimeout(() => {
        refreshAccessToken().catch(() => {});
      }, delay);
    }
  }
  tokenListeners.forEach((fn) => fn(accessToken));
}

export function endSession(reason = 'expired') {
  setAccessToken(null);
  sessionEndListeners.forEach((fn) => fn(reason));
}

/**
 * Exchanges the refresh cookie for a new access token. Concurrent callers share
 * one request. Resolves with the auth payload ({ accessToken, _id, username, ... }).
 */
export function refreshAccessToken() {
  if (!refreshInFlight) {
    refreshInFlight = api
      .post('/auth/refresh', null, { _skipAuthRetry: true })
      .then(({ data }) => {
        setAccessToken(data.accessToken);
        return data;
      })
      .catch((err) => {
        if (err.response?.status === 401) endSession('expired');
        throw err;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

api.interceptors.request.use((config) => {
  if (accessToken && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

// On 401, refresh once and replay the request; if that fails the session is over.
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config || {};
    const url = config.url || '';
    const isAuthEndpoint = /\/auth\/(login|register|refresh|logout)/.test(url);
    if (error.response?.status !== 401 || config._skipAuthRetry || config._retried || isAuthEndpoint) {
      return Promise.reject(error);
    }
    try {
      await refreshAccessToken();
    } catch {
      return Promise.reject(error);
    }
    config._retried = true;
    config.headers = { ...config.headers, Authorization: `Bearer ${accessToken}` };
    return api(config);
  }
);

export default api;
