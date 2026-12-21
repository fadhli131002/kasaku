import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, apiRequest, UserProfile } from '../lib/api';
import {
  clearPinLock,
  hasPinLock,
  INACTIVITY_LOCK_MS,
  shouldLockOnResume,
  touchLastActive,
} from '../lib/pin';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  isPinLocked: boolean;
  pinEnabled: boolean;
  refreshUser: () => Promise<void>;
  login: (username: string, password: string) => Promise<UserProfile>;
  logout: (options?: { clearPin?: boolean }) => Promise<void>;
  unlockPin: () => void;
  refreshPinStatus: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function purgeLegacyApiCaches() {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await window.caches.keys();
    await Promise.all(
      keys.filter((k) => k.includes('api-read-cache') || k.startsWith('api-')).map((k) => window.caches.delete(k))
    );
  } catch {
    // Ignore CacheStorage errors
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPinLocked, setIsPinLocked] = useState(false);
  const [pinEnabled, setPinEnabled] = useState(false);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: UserProfile }>('/auth/me');
      setUser(data.user);
      const enabled = hasPinLock(data.user.id);
      setPinEnabled(enabled);
      if (enabled && shouldLockOnResume(data.user.id)) {
        setIsPinLocked(true);
      } else {
        touchLastActive(data.user.id);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        setIsPinLocked(false);
        setPinEnabled(false);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void purgeLegacyApiCaches().finally(() => {
      void refreshUser();
    });
  }, [refreshUser]);

  // Track inactivity & visibility changes for 1-minute PIN lock (FR-AUTH-05)
  useEffect(() => {
    if (!user || !pinEnabled || isPinLocked) return;

    let timer: number | undefined;
    const resetTimer = () => {
      touchLastActive(user.id);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (hasPinLock(user.id)) {
          setIsPinLocked(true);
        }
      }, INACTIVITY_LOCK_MS);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (shouldLockOnResume(user.id)) {
          setIsPinLocked(true);
        } else {
          resetTimer();
        }
      } else {
        touchLastActive(user.id);
      }
    };

    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'scroll'];
    events.forEach((evt) => window.addEventListener(evt, resetTimer, { passive: true }));
    document.addEventListener('visibilitychange', onVisibilityChange);
    resetTimer();

    return () => {
      if (timer) window.clearTimeout(timer);
      events.forEach((evt) => window.removeEventListener(evt, resetTimer));
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [user, pinEnabled, isPinLocked]);

  const login = async (username: string, password: string) => {
    await purgeLegacyApiCaches();
    queryClient.clear();
    const data = await apiRequest<{ user: UserProfile }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const enabled = hasPinLock(data.user.id);
    setPinEnabled(enabled);
    setIsPinLocked(false);
    touchLastActive(data.user.id);
    setUser(data.user);
    return data.user;
  };

  const logout = async (options?: { clearPin?: boolean }) => {
    const currentId = user?.id;
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors during logout
    }
    if (options?.clearPin && currentId) {
      clearPinLock(currentId);
    }
    await purgeLegacyApiCaches();
    queryClient.clear();
    setUser(null);
    setIsPinLocked(false);
    setPinEnabled(false);
  };

  const unlockPin = () => {
    if (user) {
      touchLastActive(user.id);
    }
    setIsPinLocked(false);
  };

  const refreshPinStatus = () => {
    if (!user) return;
    setPinEnabled(hasPinLock(user.id));
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isPinLocked,
        pinEnabled,
        refreshUser,
        login,
        logout,
        unlockPin,
        refreshPinStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus digunakan di dalam AuthProvider');
  return ctx;
}
