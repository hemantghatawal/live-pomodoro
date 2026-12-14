# Live Pomodoro

An animated room with a shared 25-minute focus / 5-minute break rhythm. The clock is derived from absolute time, so refreshing or reopening the tab restores the current session. Lighting follows each visitor's local time.

The first release includes working and headphone poses, seated and standing stretches, direct cat play, ambient room movement, saved preferences, optional desktop notifications/chimes, and screen wake lock. Live presence now has a local Cloudflare Worker/Durable Object backend with optional disclosed virtual companions. Screen artwork is deferred. Walking and pushups are intentionally excluded.

## Develop and verify

Use Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

`npm run art` regenerates runtime WebP sheets from the retained source art. It is not required during deployment: the reviewed runtime images are committed.

## Deploy

The room builds to `dist/`; live presence additionally requires the Worker and Durable Object configured in `wrangler.toml`. Use `npm run dev` for UI + local backend, or `npm run preview:live -- --port 4174` after building. No account is needed locally. The existing `.openai/hosting.json` still identifies the earlier static Sites deployment; it does not deploy this new backend. Work remains local until deployment is explicitly requested.

See [Cloudflare static asset configuration](https://developers.cloudflare.com/workers/static-assets/binding/) for the hosting contract.

## Browser behavior

- Calm and reduced-motion preferences suppress character activities.
- The countdown recomputes from the current clock after tab visibility changes.
- Notifications require browser permission and an open page. Browsers may delay alerts in background tabs; closed-page push notifications are not supported. Some mobile browsers do not support desktop notifications.
- Sound needs a user interaction to unlock browser audio, including after a reload. With Sound saved on, tap anywhere or press a key after reloading to unlock it. Switching Sound on plays a sample.
- Wake lock depends on browser support, visibility and battery policy.
- Preferences stay in local storage; the app has no accounts. Presence uses an anonymous browser ID and short-lived server timestamps.

## Live user count

[The code walkthrough](docs/LIVE_PRESENCE.md) explains check-ins, deduplication, expiry, companion mode, tests, and later deployment.

## Release notes

[RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) records validation and outstanding checks. [PROGRESS.md](PROGRESS.md) tracks scope. [art/SPRITE_WORKFLOW.md](art/SPRITE_WORKFLOW.md) documents the current art and prompts; earlier plans are historical.
