import { DurableObject } from 'cloudflare:workers';
import { PRESENCE_TTL_MS, UUID_PATTERN, presenceSnapshot } from '../src/lib/presence';

interface Env {
  ASSETS: Fetcher;
  PRESENCE: DurableObjectNamespace<PresenceRoom>;
  VIRTUAL_COMPANIONS?: string;
}

const MAX_SESSIONS = 5000;

/** One named object owns the room's count across every Worker instance. */
export class PresenceRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, seen INTEGER NOT NULL)');
    ctx.storage.sql.exec('CREATE INDEX IF NOT EXISTS sessions_seen ON sessions(seen)');
  }

  private prune(now: number) {
    this.ctx.storage.sql.exec('DELETE FROM sessions WHERE seen <= ?', now - PRESENCE_TTL_MS);
  }

  private count() {
    return this.ctx.storage.sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM sessions').one().count;
  }

  async heartbeat(id: string) {
    // Defense in depth: only valid identifiers can reach storage, including RPC.
    if (!UUID_PATTERN.test(id)) throw new Error('Invalid visitor ID');
    const now = Date.now();
    this.prune(now);
    const existing = this.ctx.storage.sql.exec<{ seen: number }>('SELECT seen FROM sessions WHERE id = ?', id).toArray()[0];
    if (!existing && this.count() >= MAX_SESSIONS) return null;
    // Multiple tabs can check in together; coalesce their writes.
    if (!existing || now - existing.seen >= 5000) {
      this.ctx.storage.sql.exec('INSERT INTO sessions (id, seen) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET seen = excluded.seen', id, now);
    }
    const result = presenceSnapshot(this.count(), this.env.VIRTUAL_COMPANIONS === 'true', now);
    if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(now + PRESENCE_TTL_MS);
    return result;
  }

  async current() {
    const now = Date.now();
    this.prune(now);
    return presenceSnapshot(this.count(), this.env.VIRTUAL_COMPANIONS === 'true', now);
  }

  async alarm() {
    this.prune(Date.now());
    if (this.count() > 0) await this.ctx.storage.setAlarm(Date.now() + PRESENCE_TTL_MS);
  }
}

const json = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

/** Bound streamed bodies too; Content-Length is not guaranteed or trusted. */
async function readId(request: Request): Promise<string | null> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 512) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try {
    const body = JSON.parse(new TextDecoder().decode(bytes));
    return typeof body?.id === 'string' && UUID_PATTERN.test(body.id) ? body.id.toLowerCase() : null;
  } catch { return null; }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (url.pathname !== '/api/presence') return json({ error: 'Not found' }, 404);
    if (request.method !== 'GET' && request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, POST', 'Cache-Control': 'no-store' } });
    }
    try {
      const room = env.PRESENCE.getByName('main-room');
      if (request.method === 'GET') return json(await room.current());
      const origin = request.headers.get('origin');
      if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
        return json({ error: 'Origin not allowed' }, 403);
      }
      const id = await readId(request);
      if (!id) return json({ error: 'Expected a UUID v4 visitor ID in a small JSON body' }, 400);
      const snapshot = await room.heartbeat(id);
      return snapshot ? json(snapshot) : json({ error: 'Presence is busy; try again shortly' }, 503);
    } catch {
      return json({ error: 'Presence temporarily unavailable' }, 503);
    }
  },
} satisfies ExportedHandler<Env>;
