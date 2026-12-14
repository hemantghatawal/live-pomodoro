import { expect, it } from 'vitest';
import { isPresenceSnapshot, presenceSnapshot, virtualCompanions } from './presence';

it('keeps real and virtual counts separate and supports real-only mode', () => {
  const live = presenceSnapshot(2, false, 1000);
  expect(live).toEqual({ real: 2, virtual: 0, total: 2, mode: 'live', asOf: 1000 });
  const mixed = presenceSnapshot(2, true, 1000);
  expect(mixed.total).toBe(mixed.real + mixed.virtual);
  expect(mixed.real).toBe(2);
  expect(isPresenceSnapshot(mixed)).toBe(true);
});

it('rejects malformed or misleading totals', () => {
  expect(isPresenceSnapshot(null)).toBe(false);
  expect(isPresenceSnapshot({ ...presenceSnapshot(1, false, 1000), total: 500 })).toBe(false);
  expect(isPresenceSnapshot({ ...presenceSnapshot(1, false, 1000), real: -1 })).toBe(false);
  expect(isPresenceSnapshot({ ...presenceSnapshot(1, true, 1000), mode: 'live' })).toBe(false);
});

it('virtual companions vary gradually and identically for all visitors', () => {
  for (let now = 0; now < 86_400_000; now += 30_000) {
    const count = virtualCompanions(now);
    expect(count).toBeGreaterThanOrEqual(8);
    expect(count).toBeLessThanOrEqual(28);
    expect(Math.abs(count - virtualCompanions(now + 30_000))).toBeLessThanOrEqual(1);
  }
});
