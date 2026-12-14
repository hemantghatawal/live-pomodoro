// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePresence } from './usePresence';
import { HEARTBEAT_MS, PRESENCE_ID_KEY, presenceSnapshot } from '../lib/presence';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

it('reuses the browser identity, drops stale counts on failure, and recovers', async () => {
  vi.useFakeTimers();
  const id = '11111111-1111-4111-8111-111111111111';
  localStorage.setItem(PRESENCE_ID_KEY, id);
  const fetcher = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => presenceSnapshot(1, false, Date.now()) })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ok: true, json: async () => presenceSnapshot(2, false, Date.now()) });
  vi.stubGlobal('fetch', fetcher);
  const node = document.createElement('div');
  const root = createRoot(node);
  function Probe() { const state = usePresence(); return createElement('p', null, `${state.status}:${state.snapshot?.real ?? ''}`); }
  await act(async () => root.render(createElement(Probe)));
  expect(node.textContent).toBe('ready:1');
  expect(JSON.parse(fetcher.mock.calls[0]![1].body).id).toBe(id);
  await act(async () => { await vi.advanceTimersByTimeAsync(HEARTBEAT_MS); });
  expect(node.textContent).toBe('unavailable:');
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(node.textContent).toBe('ready:2');
  await act(async () => root.unmount());
  expect(vi.getTimerCount()).toBe(0);
});

it('does not accept an HTML/static fallback as a live count', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => { throw new Error('HTML'); } })));
  const node = document.createElement('div');
  const root = createRoot(node);
  function Probe() { return createElement('p', null, usePresence().status); }
  await act(async () => root.render(createElement(Probe)));
  expect(node.textContent).toBe('unavailable');
  await act(async () => root.unmount());
});
