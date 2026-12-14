import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Run against an isolated Wrangler instance with no browser connected.
const base = process.env.PRESENCE_TEST_URL ?? 'http://127.0.0.1:8788';
const endpoint = `${base}/api/presence`;
const request = (id, extra = {}) => fetch(endpoint, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }), ...extra,
});
const initial = await (await fetch(endpoint)).json();
assert.equal(initial.real, 0, 'Use an isolated presence server with no existing visitors');
const id = randomUUID();
const first = await request(id);
assert.equal(first.status, 200);
assert.match(first.headers.get('cache-control'), /no-store/);
assert.equal((await first.json()).real, 1);
const duplicates = await Promise.all(Array.from({ length: 5 }, () => request(id).then(r => r.json())));
assert.ok(duplicates.every(s => s.real === 1), 'Repeated/simultaneous tabs must count once');
assert.equal((await (await request(id.toUpperCase())).json()).real, 1);
assert.equal((await (await request(randomUUID())).json()).real, 2);
assert.equal((await request('bad-id')).status, 400);
assert.equal((await request(id, { body: 'x'.repeat(600) })).status, 400);
assert.equal((await request(id, { headers: { 'Content-Type': 'application/json', Origin: 'https://unrelated.example' } })).status, 403);
assert.equal((await fetch(endpoint, { method: 'DELETE' })).status, 405);
assert.equal((await fetch(`${base}/api/missing`)).status, 404);
assert.equal((await (await fetch(endpoint)).json()).real, 2, 'Read-only queries must not create visitors');
console.log('PASS: real Worker/SQLite API, deduplication, input validation, origin checks, read-only count. Waiting 95 seconds for expiry.');
await new Promise(resolve => setTimeout(resolve, 95_000));
const expired = await (await fetch(endpoint)).json();
assert.equal(expired.real, 0, 'Visitors must expire without an unload request');
assert.equal(expired.total, expired.real + expired.virtual);
console.log('PASS: both visitors expired; real and virtual counts remain separate.');
