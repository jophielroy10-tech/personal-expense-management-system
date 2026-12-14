import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  getAuthStatus,
  getCurrentUser,
  loginUser,
  logoutUser,
  registerAccount,
  setCsrfToken,
  setUnauthorizedHandler,
  setupAccount,
} from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [setupRequired, setSetupRequired] = useState(false);
  const [allowRegistration, setAllowRegistration] = useState(true);
  const [maintenanceInfo, setMaintenanceInfo] = useState({
    maintenanceMode: false,
    maintenanceMessage: '',
  });
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const status = await getAuthStatus();
      setCsrfToken(status.csrfToken);
      setSetupRequired(Boolean(status.setupRequired));
      setAllowRegistration(status.allowRegistration !== false);
      setMaintenanceInfo({
        maintenanceMode: Boolean(status.maintenanceMode),
        maintenanceMessage: status.maintenanceMessage || '',
      });

      if (status.authenticated) {
        const me = await getCurrentUser();
        setUser(me.user);
        setCsrfToken(me.csrfToken);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler((payload) => {
      setUser(null);
      if (typeof payload?.setupRequired === 'boolean') {
        setSetupRequired(payload.setupRequired);
      }
    });
    refreshAuth();
    return () => setUnauthorizedHandler(null);
  }, [refreshAuth]);

  const setup = async (payload) => {
    const response = await setupAccount(payload);
    setCsrfToken(response.csrfToken);
    setSetupRequired(false);
    setUser(response.user);
    return response.user;
  };

  const register = async (payload) => {
    const response = await registerAccount(payload);
    setCsrfToken(response.csrfToken);
    setSetupRequired(false);
    setUser(response.user);
    return response.user;
  };

  const login = async (payload) => {
    const response = await loginUser(payload);
    setCsrfToken(response.csrfToken);
    setSetupRequired(false);
    setUser(response.user);
    return response.user;
  };

  const logout = async () => {
    try {
      await logoutUser();
    } finally {
      setUser(null);
      setCsrfToken(null);
      await refreshAuth();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        setupRequired,
        allowRegistration,
        maintenanceInfo,
        loading,
        setup,
        register,
        login,
        logout,
        refreshAuth,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
