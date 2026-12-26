import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { API_BASE_URL } from '@/config/api';

const PING_THROTTLE_MS = 60 * 1000; // Maximum 1 ping every 60 seconds
const GPS_REFRESH_THROTTLE_MS = 10 * 1000;

function buildAuthHeaders(user: any): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = user?.token || sessionStorage.getItem('token');
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const uid = user?.user_id || user?.id;
  if (uid) {
    headers['X-User-Id'] = String(uid);
  }
  return headers;
}

export function useUserActivityTracker() {
  const { user } = useAuth();
  const location = useLocation();
  const lastPingRef = useRef<number>(0);
  const lastGpsRefreshRef = useRef<number>(0);
  const userId = user?.user_id || user?.id || null;

  // Send throttled activity ping
  const sendPing = (force = false) => {
    if (!userId) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && !force) {
      return;
    }
    const now = Date.now();
    if (!force && now - lastPingRef.current < PING_THROTTLE_MS) {
      return;
    }
    lastPingRef.current = now;

    fetch(`${API_BASE_URL}/api/user-activity/ping`, {
      method: 'POST',
      headers: buildAuthHeaders(user),
      body: JSON.stringify({ user_id: userId }),
    }).catch(() => {
      // Silently ignore network errors
    });
  };

  // Immediate ping on login / initial mount and route changes
  useEffect(() => {
    if (!userId) return;
    sendPing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, location.pathname]);

  // Passive global interaction listeners (throttled to 60s)
  useEffect(() => {
    if (!userId) return;

    const handleActivity = () => sendPing(false);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        sendPing(false);
      }
    };

    window.addEventListener('pointerdown', handleActivity, { passive: true });
    window.addEventListener('keydown', handleActivity, { passive: true });
    window.addEventListener('scroll', handleActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('pointerdown', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('scroll', handleActivity);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // Visibility-aware SSE listener for HR's "Refresh Map" live GPS refresh signal
  useEffect(() => {
    if (!userId || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      return;
    }

    let es: EventSource | null = null;

    const handleGpsRefreshRequest = async () => {
      const now = Date.now();
      if (now - lastGpsRefreshRef.current < GPS_REFRESH_THROTTLE_MS) return;
      if (!navigator.geolocation || !navigator.permissions?.query) return;

      try {
        const perm = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
        // Only refresh silently if permission is ALREADY granted (never pop up a prompt)
        if (perm.state !== 'granted') return;

        lastGpsRefreshRef.current = now;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const { latitude, longitude, accuracy } = pos.coords;
            fetch(`${API_BASE_URL}/api/employee-location-update`, {
              method: 'POST',
              headers: buildAuthHeaders(user),
              body: JSON.stringify({
                user_id: userId,
                latitude,
                longitude,
                accuracy,
                timestamp: new Date().toISOString(),
              }),
            }).catch(() => {});
          },
          () => {
            // Silently ignore geolocation errors
          },
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
        );
      } catch {
        // Silently ignore permissions API errors
      }
    };

    const connect = () => {
      if (es || document.visibilityState !== 'visible') return;
      try {
        es = new EventSource(`${API_BASE_URL}/api/presence/stream`);
        es.onmessage = (ev) => {
          try {
            const payload = JSON.parse(ev.data || '{}');
            if (payload?.type === 'request-gps-refresh') {
              void handleGpsRefreshRequest();
            }
          } catch {
            // ignore parse errors
          }
        };
        es.onerror = () => {
          if (es) {
            try { es.close(); } catch {}
            es = null;
          }
        };
      } catch {
        es = null;
      }
    };

    const disconnect = () => {
      if (es) {
        try { es.close(); } catch {}
        es = null;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        connect();
      } else {
        disconnect();
      }
    };

    connect();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
}
