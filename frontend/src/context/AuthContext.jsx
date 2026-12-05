import React, { createContext, useContext, useState, useEffect } from 'react';
import { get, post } from '../api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [competencies, setCompetencies] = useState([]);
  const [taxonomy, setTaxonomy] = useState([]);
  const [toasts, setToasts] = useState([]);

  const showToast = (message) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  };

  const loadReference = async () => {
    try {
      const data = await get('/api/competencies');
      setCompetencies(data.competencies || []);
      setTaxonomy(data.taxonomy || []);
    } catch (err) {
      console.error('Failed to load reference data', err);
    }
  };

  const checkAuth = async () => {
    setLoading(true);
    try {
      const res = await get('/api/auth/me');
      setUser(res.user);
      await loadReference();
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    checkAuth();
  }, []);

  useEffect(() => {
    const syncSession = async () => {
      try {
        const res = await get('/api/auth/me');
        setUser((prev) => {
          if (prev?.id === res.user?.id && prev?.role === res.user?.role) return prev;
          return res.user;
        });
      } catch {
        setUser((prev) => (prev ? null : prev));
      }
    };
    window.addEventListener('focus', syncSession);
    return () => window.removeEventListener('focus', syncSession);
  }, []);

  const login = async (username, password) => {
    const res = await post('/api/auth/login', { username, password });
    setUser(res.user);
    await loadReference();
    return res.user;
  };

  const register = async (payload) => {
    const res = await post('/api/auth/register', payload);
    setUser(res.user);
    await loadReference();
    return res.user;
  };

  const logout = async () => {
    try {
      await post('/api/auth/logout');
    } finally {
      setUser(null);
    }
  };

  const refreshUser = async () => {
    try {
      const res = await get('/api/auth/me');
      setUser(res.user);
      return res.user;
    } catch {
      return null;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        competencies,
        taxonomy,
        login,
        register,
        logout,
        refreshUser,
        showToast,
        refreshReference: loadReference,
        updateUser: setUser,
      }}
    >
      {children}
      <div id="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.message}
          </div>
        ))}
      </div>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
