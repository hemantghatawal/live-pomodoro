export const HEARTBEAT_MS = 30_000;
export const PRESENCE_TTL_MS = 90_000;
export const PRESENCE_ID_KEY = 'live-pomodoro-visitor-v1';
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface PresenceSnapshot {
  real: number;
  virtual: number;
  total: number;
  mode: 'live' | 'companions';
  asOf: number;
}

/** Shared, gradual variation. Virtual companions are never stored as visitors. */
export function virtualCompanions(now: number): number {
  const minutes = now / 60_000;
  return Math.round(18 + 5 * Math.sin(minutes / 240) + 3 * Math.sin(minutes / 17) + 2 * Math.sin(minutes / 7));
}

export function presenceSnapshot(real: number, companions: boolean, now: number): PresenceSnapshot {
  const virtual = companions ? virtualCompanions(now) : 0;
  return { real, virtual, total: real + virtual, mode: companions ? 'companions' : 'live', asOf: now };
}

export function isPresenceSnapshot(value: unknown): value is PresenceSnapshot {
  if (!value || typeof value !== 'object') return false;
  const v = value as PresenceSnapshot;
  return [v.real, v.virtual, v.total].every(n => Number.isSafeInteger(n) && n >= 0)
    && v.total === v.real + v.virtual && Number.isFinite(v.asOf)
    && (v.mode === 'companions' || (v.mode === 'live' && v.virtual === 0));
}
