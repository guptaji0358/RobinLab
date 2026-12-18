# Companion cloud sync — design

Status: **built and tested locally behind `?sync=1`; not deployed** (2026-12-19). Decision taken: opt-in sync code, no accounts.

## Goal

A visitor who chooses to can keep the robot's memory in the cloud and continue it on another device. Everyone else behaves as today: local only, nothing sent.

## How it works

1. **Turn on.** The browser creates a random 128-bit code (`crypto.getRandomValues`), shows it once as `XXXX-XXXX-…` (base32), and uploads the current memory.
2. **Link another device.** The visitor types the code. If that device already has memory, ask: **Use the saved robot** (default), **Combine both**, or **Cancel**.
3. **Keep in step.** Download on page load; upload about 30 s after a change. Offline or on error, carry on locally and retry on the next load.
4. **Stop.** "Turn off on this device" keeps the cloud copy. "Delete cloud copy" removes it for every device.

The code is the only key. A lost code cannot be recovered, and anyone who has it can read and change that robot.

## What syncs

| Synced | Stays local |
| --- | --- |
| `rl-bot-bandit` (beliefs, needs, personality, recall, visits) | companion position, greeting time |
| IndexedDB `episodes`, `semantic`, `procedural`, `meta` (summaries, macro book), `lessons` | UI preferences, caches, `bot.glb` |

## Server

It reuses `projects_service` and the existing PostgreSQL. No new database or paid service.

```
browser ──> /api/companion  (Pages Function proxy) ──> projects_service ──> PostgreSQL
```

Migration `0004_companion_sync` (additive):

```sql
CREATE TABLE companion_profiles (
    code_hash      TEXT PRIMARY KEY,          -- SHA-256 of the code; the code is never stored
    version        INTEGER NOT NULL,
    schema_version INTEGER NOT NULL,
    data           TEXT NOT NULL,             -- one JSON document
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
);
CREATE INDEX idx_companion_updated ON companion_profiles (updated_at);
```

The document may only have these keys: `epoch`, `brain`, `episodes`, `semantic`, `procedural`, `meta`, `lessons`. A `PUT` with `version > 0` for a deleted profile returns `404`.

One document per code is enough: it is small, always read and written whole, and never queried by field.

The code travels in `Authorization: Bearer <code>`, never in a URL. The write token for projects is not involved.

| Request | Body | Result |
| --- | --- | --- |
| `GET /api/companion` | — | `200 {version, schema_version, data}`, or `404` |
| `PUT /api/companion` | `{version, schema_version, data}` | `200 {version}`; `version: 0` creates; `409` if the stored version differs |
| `DELETE /api/companion` | — | `204` |

Limits: body at most 512 KB (a test profile with 300 full episodes is about 177 KB), only the known top-level keys, `no-store` responses, and no logging of headers or bodies. Add a Cloudflare rate-limiting rule on `/api/companion`, mainly to stop mass profile creation; guessing a 128-bit code is not practical.

## Merging

Used when two devices changed the memory (`409`), or on **Combine both**. A pure function, `merge(local, cloud)`, so it can be tested in Node. Merging the same copy twice must change nothing.

| Data | Rule |
| --- | --- |
| episodes | union by a random `uid` per episode; then trim to 300 by the existing importance order, without adding to summaries |
| semantic counters, summaries | per key, the higher counts and latest `lastSeen` |
| bandit beliefs | per key, the one with the larger `n` |
| needs, personality, recall, recent | the copy saved last |
| visits, lastVisit | the higher value |
| lessons | per key, a confirmed or refuted copy over a hypothesis, then the one with more support plus contradictions |
| macros and macro book | the copy saved last |

Taking the higher count loses some activity when two devices are used at once, but never counts anything twice. Lesson visit numbers are per device, so they are not unioned.

**Reset** raises an `epoch` number in the document. A device holding an older epoch discards its copy instead of merging, so a deleted memory does not come back. After **Delete cloud copy**, other devices get `404`: they turn sync off and must not re-upload.

## Client changes

- `js/bot/sync.js` (merge), `sync-client.js` (code, upload, download), `sync-panel.js` (button and panel). **Done.**
- `js/bot-brain.js`: `RLBrain.sync` reads the memory and reloads `state` and the caches after a download. **Done.**
- `js/bot/memory.js`: add `uid` to new episodes (backfill old ones), and export and import of all stores. **Done.**
- `js/bot-brain.js` records `savedAt` when an outcome is learned, which decides the copy saved last. **Done.**
- A small "Sync companion" panel on the companion.
- Do not rely on an upload when the page closes: `keepalive` requests are limited to 64 KB. Mark the copy unsent and upload on the next load.

## Privacy

Shown before turning on: what is stored (the robot's learned behaviour and a timestamped log of interactions with it), that no name or email is collected, how to delete it, and that profiles unused for 12 months are removed. The hosts may log IP addresses as they do for any request. Update the "Nothing is sent anywhere" comment in `bot-brain.js`.

## Before removing the flag

- Remove profiles unused for 12 months (not built), then say so in the panel.
- Add the Cloudflare rate-limiting rule.
- Sync is tested with one tab per browser; two open tabs share storage but not the running robot.

## Build order

1. Table, endpoints and tests (SQLite and PostgreSQL).
2. `merge` and export/import, with Node tests: idempotent, order-independent, reset respected.
3. Pages proxy and dev-server proxy.
4. Panel and brain reload, behind `?sync=1`.
5. Two-browser test, then remove the flag.

Deployment needs a backend redeploy (same blocker as `DATA-ARCHITECTURE.md`) and a Pages deploy.
