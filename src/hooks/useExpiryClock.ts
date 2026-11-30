import { useEffect, useMemo, useState } from 'react';

const MAX_TIMEOUT_MS = 2_147_000_000; // Safe below 32-bit signed int limit (~24.8 days)

/**
 * Returns current epoch ms (`nowMs`) and automatically refreshes:
 * 1. At the exact clock time the earliest future expiry timestamp arrives (+50ms guard so it never fires early).
 * 2. Immediately when the browser tab regains focus or visibility after sleep/backgrounding.
 * 3. Every 60 seconds as a lightweight fallback heartbeat.
 */
export function useExpiryClock(expiryTimestamps: (number | undefined | null)[]): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const expiryKey = useMemo(() => {
    const valid = expiryTimestamps
      .map((t) => Number(t))
      .filter((t) => Number.isFinite(t) && t > 0)
      .sort((a, b) => a - b);
    return Array.from(new Set(valid)).join(',');
  }, [expiryTimestamps]);

  useEffect(() => {
    const parsed = expiryKey
      ? expiryKey
          .split(',')
          .map((s) => Number(s))
          .filter((n) => Number.isFinite(n) && n > 0)
      : [];

    let expiryTimer: number | undefined;

    const scheduleNext = () => {
      if (expiryTimer !== undefined) {
        window.clearTimeout(expiryTimer);
        expiryTimer = undefined;
      }
      const current = Date.now();
      const nextExpiry = parsed.find((t) => t > current);
      if (nextExpiry !== undefined) {
        const remainingMs = nextExpiry - current + 50;
        const delayMs = Math.min(MAX_TIMEOUT_MS, Math.max(50, remainingMs));
        expiryTimer = window.setTimeout(() => {
          setNowMs(Date.now());
          scheduleNext();
        }, delayMs);
      }
    };

    const syncNow = () => {
      setNowMs(Date.now());
      scheduleNext();
    };

    syncNow();

    const heartbeat = window.setInterval(syncNow, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncNow();
    };
    window.addEventListener('focus', syncNow);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (expiryTimer !== undefined) window.clearTimeout(expiryTimer);
      window.clearInterval(heartbeat);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [expiryKey]);

  return nowMs;
}
