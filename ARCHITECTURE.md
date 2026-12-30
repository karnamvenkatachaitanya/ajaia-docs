# Architecture

A short note on what this build prioritizes and why.

## The shape

```
Browser (vanilla JS, Quill)  ──fetch/JSON──►  Express (server.js)  ◄── api/index.js (Vercel)
                                                  │
                                      ┌───────────┴────────────┐
                                  src/markdown.js          src/store.js
                                  src/multipart.js             │
                                                  file: data/db.json
                                                  kv:   Upstash Redis (one JSON value)
```

One Node process serves the static client and the JSON API. Documents are stored as Quill deltas, so formatting is preserved exactly rather than round-tripped through HTML.

## What I prioritized, in order

1. **A working end-to-end product over breadth.** The five required capabilities (create/edit, import, share, persist, ship) all work against the real API. Nothing in the UI is a mock.
2. **A believable sharing model.** Access is enforced on the server for every read and write, not hidden in the UI: an unshared document returns 404 to another user (no existence leak), an editor cannot delete or re-share, a viewer cannot write. That logic is the part of the app most likely to be reviewed closely, so it is also the part with the most test coverage.
3. **Reviewability.** Two runtime dependencies, no build step, no external services. A reviewer runs `npm install && npm start` and is inside the product in under a minute; the whole database is one JSON file they can open.
4. **Editor quality within a small scope.** Quill gives reliable rich text in an afternoon. Storing its delta (rather than HTML) keeps bold/italic/lists/headings exact across saves and lets the Markdown export be deterministic.

## Decisions worth explaining

**Quill deltas, not HTML.** HTML round trips lose intent (`<b>` vs `<strong>`, nested list markers, empty paragraphs) and invite XSS when rendered back. A delta is the editor's own model: it saves what the user sees. The cost is a conversion layer for import/export, which is isolated in `src/markdown.js` and unit tested.

**A storage adapter with two backends.** Routes never touch storage directly: they mutate `store.data` and call `store.save()`. Two backends implement that narrow surface (`data`, `load`, `save`, `flush`) — a JSON file with debounced atomic writes, and Upstash Redis over its REST API where the whole dataset is one JSON value. The backend is chosen once at boot from the environment, so `npm start` is untouched and Vercel needs no rewrite of the app: no KV variables, file store; KV variables, Redis. The two things the KV backend has to get right are that each request reads the current snapshot before it runs (it may land on a different instance) and that its write lands before the response ends (a function can freeze the moment it returns). Both live in one middleware in `server.js` and both are tested against a fake Upstash REST server, so the deployed path is not the untested one.

**A JSON file store, documented.** SQLite (native build) or Postgres would both be more "production", but for a 4-hour scope the JSON store removes an entire class of setup failure for the reviewer while still being a real server-side database: writes are atomic (temp file + rename), debounced, flushed on SIGTERM, and a corrupt file is backed up rather than crashing the app.

**Two dependencies.** `express` and `cookie-parser`. Multipart parsing for a single file field is ~60 lines (`src/multipart.js`) and Markdown conversion is ~150 (`src/markdown.js`); both are tested, both are smaller than the middleware they replace, and neither needs a native build. Fewer dependencies also means a smaller supply-chain surface for a reviewer to trust.

**Seeded accounts, real sessions.** Identity is mocked (three seeded users, one demo password) but the mechanics are not: scrypt password hashes, HMAC-signed HTTP-only cookies, server-side role checks on every request. Swapping in an identity provider means replacing `/api/login` and `src/auth.js`.

**No build step.** Plain JS + vendored Quill means the deployed artifact is the source. It costs some developer ergonomics (no JSX, manual DOM) and I accepted that for deployment reliability under a time limit.

## Interface

The visual layer is hand-written CSS with tokens (`public/styles.css`): one type scale, one accent colour, a warm neutral surface, and Inter served locally from `public/fonts/` so no page load depends on a font CDN. The document list is laid out as a workspace rather than a table of links: sidebar filters, rows carrying a preview, your role and the last edit, and a single first-run empty state for a new account. The editor is a centred 748px column with the title as its own field, so the document's own headings start at H1 in the body rather than repeating the title.

## Intentional cuts

- **Real-time co-editing.** No CRDT/OT, no websockets, no presence indicators. This is the largest honest gap: two people editing the same document will overwrite each other (last write wins per save). A "someone else is editing" poll would be the cheapest first step.
- **Autosave is per-client, last-write-wins.** No conflict detection, no version history, no undo across sessions. On Redis the whole dataset is one value written whole per save, so concurrent saves across function instances also resolve last-write-wins.
- **No permissions beyond viewer/editor.** No comment-only role, no link sharing, no per-document expiry.
- **No pagination, no search on the server.** The document list is fetched whole and filtered in the browser; fine for tens of documents, not for thousands.
- **No upload of `.docx` or attachments.** Deliberately limited to `.txt`/`.md`, stated in the UI and README, because a real `.docx` pipeline is a day of work on its own.
- **Cookie `secure` is derived from the request** (`req.secure` behind a trusted proxy) so the demo works over http locally and https when deployed.

## If this grew

1. Replace the single Redis value with one key per document (or Postgres) so two writers never touch the same key, and add an index on `owner_id`/`collaborator`.
2. Add optimistic concurrency: every save sends the document `version`; a mismatch returns 409 and the client offers "reload" or "overwrite". This is a small change that fixes the worst multi-user failure.
3. Real-time presence and co-editing with Yjs over websockets, since Quill has a maintained Yjs binding.
4. Split the client into modules once it passes ~1,000 lines; today it is one file on purpose.
5. Add rate limiting on `/api/login` and `/api/import`, and structured request logging.
