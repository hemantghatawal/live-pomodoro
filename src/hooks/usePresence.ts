import { useEffect, useState } from 'react';
import { HEARTBEAT_MS, PRESENCE_ID_KEY, UUID_PATTERN, isPresenceSnapshot, type PresenceSnapshot } from '../lib/presence';

export type PresenceState = { status: 'loading' | 'unavailable'; snapshot: null }
  | { status: 'ready'; snapshot: PresenceSnapshot };

let memoryId: string | undefined;
function storedVisitorId(): string {
  try {
    const saved = localStorage.getItem(PRESENCE_ID_KEY);
    if (saved && UUID_PATTERN.test(saved)) return saved;
    const id = memoryId ??= crypto.randomUUID();
    localStorage.setItem(PRESENCE_ID_KEY, id);
    return id;
  } catch {
    // Storage-blocking browsers still work, but cannot deduplicate across tabs.
    return memoryId ??= crypto.randomUUID();
  }
}

async function visitorId(): Promise<string> {
  // Serialize first creation across tabs where Web Locks is available.
  if (navigator.locks) return navigator.locks.request(PRESENCE_ID_KEY, storedVisitorId);
  return storedVisitorId();
}

export function usePresence(): PresenceState {
  const [state, setState] = useState<PresenceState>({ status: 'loading', snapshot: null });
  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let inFlight = false;
    let controller: AbortController | undefined;

    const checkIn = async () => {
      if (stopped || inFlight) return;
      window.clearTimeout(timer);
      inFlight = true;
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 8000);
      try {
        if (!navigator.onLine) throw new Error('Offline');
        const id = await visitorId();
        if (stopped) return;
        const response = await fetch('/api/presence', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }), cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) throw new Error('Presence unavailable');
        const snapshot: unknown = await response.json();
        if (!isPresenceSnapshot(snapshot)) throw new Error('Invalid response');
        if (!stopped) setState({ status: 'ready', snapshot });
      } catch {
        // Never keep a stale total or substitute simulated people after failure.
        if (!stopped) setState({ status: 'unavailable', snapshot: null });
      } finally {
        window.clearTimeout(timeout);
        inFlight = false;
        if (!stopped) timer = window.setTimeout(checkIn, HEARTBEAT_MS);
      }
    };
    const resume = () => { if (!document.hidden) void checkIn(); };
    const offline = () => { controller?.abort(); setState({ status: 'unavailable', snapshot: null }); };
    void checkIn();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', checkIn);
    window.addEventListener('offline', offline);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', checkIn);
      window.removeEventListener('offline', offline);
    };
  }, []);
  return state;
}
