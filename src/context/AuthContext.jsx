import { createContext, useContext, useState, useEffect } from 'react';
import { API_BASE } from '../utils/api';

const API = `${API_BASE}/api/auth`;
const TOKEN_KEY = 'liftlog-token';
const AuthContext = createContext(null);

export function useAuth() {
  return useContext(AuthContext);
}

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function saveToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // localStorage may be unavailable in some contexts.
  }
}

async function readResponse(res) {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getToken()));
  const [sessionError, setSessionError] = useState(false);
  const [waking, setWaking] = useState(false);
  const [attempt, setAttempt] = useState(0);

  function retrySession() {
    setSessionError(false);
    setLoading(true);
    setWaking(false);
    setAttempt((previous) => previous + 1);
  }

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      setWaking(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const notice = setTimeout(() => {
      if (!cancelled) setWaking(true);
    }, 5_000);
    const timeout = setTimeout(() => controller.abort(), 75_000);
    async function verifySession() {
      try {
        const res = await fetch(`${API}/me`, {
          signal: controller.signal,
          credentials: 'include',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await readResponse(res);
        if (cancelled) return;
        if (res.status === 401 || (res.status === 404 && data?.error === 'User not found')) {
          if (getToken() === token) saveToken(null);
          setUser(null);
          return;
        }
        if (!res.ok || !data?.id) throw new Error('Session verification unavailable');
        setUser(data);
      } catch {
        if (!cancelled) setSessionError(true);
      } finally {
        clearTimeout(notice);
        clearTimeout(timeout);
        if (!cancelled) {
          setLoading(false);
          setWaking(false);
        }
      }
    }
    verifySession();
    return () => {
      cancelled = true;
      clearTimeout(notice);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  async function login(email, password) {
    const res = await fetch(`${API}/login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await readResponse(res);
    if (!res.ok) throw new Error(data.error || 'Login failed');
    saveToken(data.token);
    setUser(data.user);
    return data;
  }

  async function signup(name, email, password) {
    const res = await fetch(`${API}/signup`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });
    const data = await readResponse(res);
    if (!res.ok) throw new Error(data.error || 'Signup failed');
    saveToken(data.token);
    setUser(data.user);
    return data;
  }

  async function logout() {
    const token = getToken();
    try {
      await fetch(`${API}/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    } finally {
      saveToken(null);
      setUser(null);
    }
  }

  return <AuthContext.Provider value={{ user, loading, waking, sessionError, retrySession, login, signup, logout }}>{children}</AuthContext.Provider>;
}
