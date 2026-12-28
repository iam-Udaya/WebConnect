import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { connectSocket, disconnectSocket } from '../socket';
import api, { setAccessToken, refreshAccessToken, onSessionEnded } from '../api/axios';

const AuthContext = createContext(null);

const profileOf = (data) => ({ _id: data._id, username: data.username, email: data.email, avatar: data.avatar || '' });

// Pre-Phase-3 builds kept a 7-day token in localStorage; remove it on sight.
const purgeLegacyStorage = () => {
  try {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  } catch {
    /* storage unavailable */
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const clearLocal = useCallback(() => {
    disconnectSocket();
    setAccessToken(null);
    setUser(null);
  }, []);

  // Restore the session from the httpOnly refresh cookie (nothing is kept in storage).
  useEffect(() => {
    purgeLegacyStorage();
    let cancelled = false;
    refreshAccessToken()
      .then((data) => {
        if (cancelled) return;
        setUser(profileOf(data));
        connectSocket();
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Session ended elsewhere (refresh rejected, logout on another device, revocation).
  useEffect(() => onSessionEnded(() => clearLocal()), [clearLocal]);

  const login = useCallback((userData, accessToken) => {
    setAccessToken(accessToken);
    setUser(profileOf(userData));
    connectSocket();
  }, []);

  /** Ends the session on the server (cookie + live sockets), then locally. */
  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* offline: the session still expires server-side */
    }
    clearLocal();
  }, [clearLocal]);

  const logoutEverywhere = useCallback(async () => {
    try {
      await api.post('/auth/logout-all');
    } catch {
      /* ignore */
    }
    clearLocal();
  }, [clearLocal]);

  const updateUser = useCallback((updatedData) => {
    setUser((prev) => ({ ...prev, ...updatedData }));
  }, []);

  return (
    <AuthContext.Provider value={{ user, login, logout, logoutEverywhere, updateUser, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);
