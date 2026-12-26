import { describe, it, expect } from 'vitest';
import {
  getOnlineStatus,
  formatLastActive,
  ONLINE_THRESHOLD_MS,
  IDLE_THRESHOLD_MS,
} from '@/utils/onlineStatus';

describe('onlineStatus utilities', () => {
  const baseNow = new Date('2026-12-26T08:35:00.000Z').getTime();

  it('returns "online" when last_active_at is within 5 minutes', () => {
    const twoMinsAgo = new Date(baseNow - 2 * 60 * 1000).toISOString();
    const exactlyFiveMinsAgo = new Date(baseNow - ONLINE_THRESHOLD_MS).toISOString();

    expect(getOnlineStatus(twoMinsAgo, false, baseNow)).toBe('online');
    expect(getOnlineStatus(exactlyFiveMinsAgo, false, baseNow)).toBe('online');
  });

  it('returns "idle" when last_active_at is > 5 minutes and <= 30 minutes', () => {
    const sixMinsAgo = new Date(baseNow - 6 * 60 * 1000).toISOString();
    const exactlyThirtyMinsAgo = new Date(baseNow - IDLE_THRESHOLD_MS).toISOString();

    expect(getOnlineStatus(sixMinsAgo, false, baseNow)).toBe('idle');
    expect(getOnlineStatus(exactlyThirtyMinsAgo, false, baseNow)).toBe('idle');
  });

  it('returns "offline" when last_active_at is > 30 minutes', () => {
    const thirtyOneMinsAgo = new Date(baseNow - 31 * 60 * 1000).toISOString();
    expect(getOnlineStatus(thirtyOneMinsAgo, false, baseNow)).toBe('offline');
  });

  it('returns "offline" immediately when isSignedOut is true, even with recent timestamp', () => {
    const oneSecAgo = new Date(baseNow - 1000).toISOString();
    expect(getOnlineStatus(oneSecAgo, true, baseNow)).toBe('offline');
    // Last Active formatting is preserved
    expect(formatLastActive(oneSecAgo)).not.toBe('No activity yet');
  });

  it('returns "offline" and "No activity yet" for null, undefined, or invalid timestamps', () => {
    expect(getOnlineStatus(null, false, baseNow)).toBe('offline');
    expect(getOnlineStatus(undefined, false, baseNow)).toBe('offline');
    expect(getOnlineStatus('not-a-date', false, baseNow)).toBe('offline');

    expect(formatLastActive(null)).toBe('No activity yet');
    expect(formatLastActive(undefined)).toBe('No activity yet');
    expect(formatLastActive('invalid')).toBe('No activity yet');
  });
});
