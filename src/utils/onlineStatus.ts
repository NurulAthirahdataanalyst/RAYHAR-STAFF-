export type OnlineStatus = 'online' | 'idle' | 'offline';

export const ONLINE_THRESHOLD_MS = 5 * 60 * 1000;  // 5 minutes
export const IDLE_THRESHOLD_MS = 30 * 60 * 1000;   // 30 minutes

export function getOnlineStatus(
  lastActiveAt?: string | null,
  isSignedOut?: boolean | null,
  nowMs: number = Date.now()
): OnlineStatus {
  if (isSignedOut || !lastActiveAt) {
    return 'offline';
  }

  const timestamp = new Date(lastActiveAt).getTime();
  if (!Number.isFinite(timestamp)) {
    return 'offline';
  }

  const difference = Math.max(0, nowMs - timestamp);
  if (difference <= ONLINE_THRESHOLD_MS) {
    return 'online';
  }
  if (difference <= IDLE_THRESHOLD_MS) {
    return 'idle';
  }
  return 'offline';
}

export function formatLastActive(lastActiveAt?: string | null): string {
  if (!lastActiveAt) return 'No activity yet';
  const date = new Date(lastActiveAt);
  if (isNaN(date.getTime())) return 'No activity yet';

  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export const ONLINE_STATUS_META: Record<
  OnlineStatus,
  { label: string; emoji: string; color: string; dotClass: string; textClass: string }
> = {
  online: {
    label: 'Online',
    emoji: '🟢',
    color: '#10b981',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-400',
  },
  idle: {
    label: 'Idle',
    emoji: '🟡',
    color: '#f59e0b',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-400',
  },
  offline: {
    label: 'Offline',
    emoji: '🔴',
    color: '#f43f5e',
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-700 dark:text-rose-400',
  },
};
