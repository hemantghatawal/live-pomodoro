# Live room count: how it works

The counter sits below “Break at…” / “Focus at…”. It has a real presence backend and an optional virtual-companion layer. These are separate numbers throughout the system.

## 1. Run it locally

```sh
npm ci
npm run build
npm run dev
```

`npm run dev` starts two local processes:

- Vite serves the UI (normally http://localhost:5173).
- Wrangler serves the real Worker and Durable Object on http://127.0.0.1:8787.

Vite forwards `/api/*` to Wrangler, so the browser uses one origin. No Cloudflare login or API key is needed for local mode. Stop both with Ctrl+C. If a port is already occupied, stop your previous copy first.

To preview the built application with its backend in one process:

```sh
npm run build
npm run preview:live -- --port 4174
```

Open http://127.0.0.1:4174. Use a free port if another preview is running there. Ordinary `npm run preview` only serves static files; it does not provide the presence backend.

Local presence is shared only by browsers reaching this local server. It is not the visitor count of the previously deployed static staging site.

## 2. Follow one visitor through the code

```text
Browser opens room
  → usePresence gets or creates an anonymous browser UUID
  → POST /api/presence { id: UUID }
  → Worker validates the request
  → PRESENCE.getByName('main-room') selects the shared Durable Object
  → upsert the visitor's last-seen time in SQLite
  → remove expired entries and count remaining rows
  → return { real, virtual, total, mode, asOf }
  → Presence component renders below the timer
```

The browser repeats this check-in every 30 seconds. The timer itself does not depend on the server and keeps working if presence goes offline.

### Browser identity: `src/hooks/usePresence.ts`

`storedVisitorId()` reads `live-pomodoro-visitor-v1` from local storage. If it does not exist, it creates `crypto.randomUUID()` and saves it.

This is a browser identifier, not an account, name, email, or IP address. Two tabs on the same origin reuse it. Web Locks serializes first-time creation in supported browsers to avoid two tabs racing to create different IDs.

When storage is blocked, each tab uses an in-memory identity. Cross-tab deduplication is then unavailable. Different profiles, browsers, devices, cleared storage and private windows can count separately. This measures recent browser sessions, not verified unique humans.

### Check-in: `src/hooks/usePresence.ts`

The core request is:

```ts
await fetch('/api/presence', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ id }),
  cache: 'no-store',
  signal: controller.signal,
});
```

The hook prevents overlapping requests, aborts requests after eight seconds, retries after 30 seconds, and immediately checks again when the page returns to visibility or the connection returns. It clears requests and timers on unmount.

On failure the UI says “Live count unavailable”; it does not keep a stale number or silently replace failed real data with imaginary visitors. Successful responses restore the count automatically.

### Routing and validation: `worker/index.ts`

The Worker serves the built site through `ASSETS`. It handles only `/api/presence` for counting:

- `POST` checks in a visitor and returns a snapshot.
- `GET` returns a snapshot without adding a visitor.
- Other API paths return 404 and unsupported methods return 405.

JSON bodies are capped at 512 bytes, IDs must be UUID v4, and cross-origin browser check-ins are rejected. IDs are normalized to lowercase. Responses use `Cache-Control: no-store` so a cached result is not mistaken for the current count.

### Shared room: `PresenceRoom` in `worker/index.ts`

Every request selects the same room:

```ts
const room = env.PRESENCE.getByName('main-room');
```

A Durable Object gives that room one coordinated storage owner even when requests arrive at different Worker instances. An ordinary global JavaScript variable in a Worker would not give a trustworthy shared count.

The table is:

```sql
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  seen INTEGER NOT NULL
);
```

Each check-in uses an upsert:

```sql
INSERT INTO sessions (id, seen) VALUES (?, ?)
ON CONFLICT(id) DO UPDATE SET seen = excluded.seen;
```

An existing ID updates its timestamp instead of adding another row. Repeated check-ins within five seconds skip redundant writes. The query parameters are bound, not inserted into SQL text.

Expired visitors are deleted before returning the count:

```sql
DELETE FROM sessions WHERE seen <= ?;
SELECT COUNT(*) AS count FROM sessions;
```

The cutoff is `Date.now() - 90_000`. A scheduled Durable Object alarm also cleans up after traffic stops. It reschedules only while sessions remain. Stored timestamps survive runtime restarts.

We intentionally do not decrement on tab close: browsers cannot reliably deliver an unload event, and closing one tab must not remove someone who still has another tab open.

## 3. Real visitors versus virtual companions

Current default in `wrangler.toml`:

```toml
[vars]
VIRTUAL_COMPANIONS = "true"
```

This renders, for example:

```text
23 here with you
1 live visitor · 22 virtual companions
```

`src/lib/presence.ts` computes a deterministic, slowly changing virtual count using several sine waves. It stays between 8 and 28 and changes by at most one per 30-second sample. Everyone requesting at the same moment receives the same virtual value. It is recomputed from server time; no fake visitor rows are inserted into SQLite.

For real-only mode, change the value to `"false"` and restart the local Worker:

```toml
VIRTUAL_COMPANIONS = "false"
```

Then the UI says “1 person here now” or “12 people here now”, with “Recent visitors, including you”. There is no client-side secret switch and no fake fallback when the backend fails.

The numbers in documentation are examples; they are not an assertion about the current audience.

## 4. Where to change things

| Change | File |
| --- | --- |
| Counter wording and styling | `src/components/hud/Presence.tsx` |
| Position below timer | `src/App.tsx` |
| Browser identity, polling, retries | `src/hooks/usePresence.ts` |
| 30-second interval and 90-second expiry | `src/lib/presence.ts` |
| Virtual variation and response shape | `src/lib/presence.ts` |
| Worker API, validation, SQLite, cleanup | `worker/index.ts` |
| Backend bindings and companion mode | `wrangler.toml` |
| Development API proxy | `vite.config.ts` |
| Starting both development processes | `scripts/dev.mjs` |

## 5. Verify the behavior

```sh
npm test
npm run build
```

For an actual Worker/SQLite integration check, start an isolated local server with no browser attached:

```sh
npx wrangler dev --ip 127.0.0.1 --port 8788 --persist-to /tmp/pomodoro-presence-test-state
```

In another terminal:

```sh
node scripts/test-presence-api.mjs
```

This sends temporary test IDs and verifies deduplication, concurrent check-ins, validation, same-origin protection, read-only queries and real expiry after 95 seconds. Use an empty/expired test room. Do not point this script at a public production site.

Manual check: open the local app in two tabs of the same browser; the real count should remain one. Open it in a separate browser/private session and it should become two. Close that session and allow up to 90 seconds plus the remaining tab's next poll (up to another 30 seconds) to see it disappear.

## 6. Timing and operating limits

This is approximate presence. Browser throttling and device sleep can delay background check-ins long enough for a visitor to expire; they rejoin on the next successful check-in. We do not claim that “page open” proves someone is focusing.

The initial implementation is one room with a 5,000-session safety cap. New IDs above that cap receive a temporary-unavailable response while existing visitors can refresh. Same-origin checks, body limits and write coalescing are basic safeguards, not bot-proof human verification. A determined caller can manufacture UUIDs. Before a public launch, configure request rate limiting and monitor traffic/costs. At scale, a heartbeat every 30 seconds is about 120 requests per continuously connected browser-hour; duplicate tabs make additional requests even though they do not add to the count.

The application stores only anonymous identifiers and recent timestamps for this feature. It collects no user names, email addresses or IP addresses in its presence table. Local storage retains the browser ID; server rows expire, with physical cleanup handled by requests/alarms.

## 7. Deploy later — only when you choose

Nothing is deployed by these changes. The existing `.openai/hosting.json` still describes the old static Sites deployment. That static hosting setup cannot run this Durable Object simply by copying `dist/`.

The prepared backend targets a direct Cloudflare Workers deployment using `wrangler.toml`. When you explicitly decide to deploy there, you will need a Cloudflare account with Workers/Durable Objects available and permission to deploy the project. Then the usual sequence is:

```sh
npx wrangler login
npm run build
npx wrangler deploy
```

Those commands are instructions for later, not commands run as part of this implementation. The `presence-v1` migration creates the SQLite-backed Durable Object binding. Keep already deployed migrations immutable. If you want to continue using Sites hosting instead, resolve a supported shared-backend integration first; do not publish the static bundle and assume the counter is live.

No Cloudflare account token belongs in frontend code. For the current same-origin design, the frontend needs no API key or hard-coded API hostname.

## Official references

- [Durable Object storage](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/)
- [SQLite storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)
- [Durable Object alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)
