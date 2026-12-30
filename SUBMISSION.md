# SUBMISSION — Ajaia Docs

Candidate: Karnam Venkata Chaitanya · venkatachaitanyakarnam@gmail.com

## Links to fill in before submitting

| Item | Value |
| --- | --- |
| Live product URL | https://ajaia-docs-one-kohl.vercel.app/ _(attach Upstash Redis in Vercel Storage + redeploy so `/healthz` reports `"backend":"kv"`)_ |
| Walkthrough video (3–5 min) | _pending recording — script in `WALKTHROUGH_SCRIPT.md`_ |
| Google Drive folder with all materials | _pending upload of this folder_ |

Reviewer credentials: the sign-in screen lists three seeded accounts. All use the password **`demo1234`**.
`alice@ajaia.dev`, `bob@ajaia.dev`, `carol@ajaia.dev`.

## What is in this folder

```
README.md               Setup, run instructions, API, screenshots, deployment
ARCHITECTURE.md         Priorities, tradeoffs, intentional cuts, what comes next
AI_WORKFLOW.md          AI tools used, what was changed or rejected, how it was verified
SUBMISSION.md           This file
DEPLOY.md               One-command deploy path and exact host instructions
WALKTHROUGH_SCRIPT.md   Shot list for the 3–5 minute video
server.js               Express app: routes, validation, access control
api/index.js            Vercel function entry: the same Express app as the handler
vercel.json             Rewrites every path to that function; bundles public/ with it
src/                    Store (JSON file or Upstash Redis), auth, seed data, Markdown conversion, multipart parsing
public/                 Client (index.html, app.js, styles.css) and vendored Quill
test/                   API tests and converter unit tests
screenshots/            Nine screenshots of the working product plus a demo GIF
scripts/shoot.mjs       The script that captured them (real Chrome, real server)
Dockerfile, render.yaml, .env.example   Deployment
```

Run it:

```bash
npm install && npm start     # http://localhost:3000
npm test                     # 15 tests
```

## What is working end to end

- Create a document, rename it inline, edit with rich text, autosave, and reopen it after a refresh — verified in a real browser, with the typed text asserted after a page reload.
- Rich text: bold, italic, underline, strikethrough, H1–H3, bulleted and numbered lists, blockquote, code block, links. Stored as a Quill delta, so formatting survives every save and reload.
- Import a `.txt` or `.md` file as a new editable document. Markdown headings, lists, bold/italic and links become real formatting; a leading `#` heading becomes the title, otherwise the filename does. Supported types are stated in the header and enforced server-side (1 MB limit).
- Sharing: one owner per document; the owner grants a seeded user **view** or **edit** access, changes the role, or removes access. "Owned by me" and "Shared with me" are separate sections with visible role badges. Access is enforced on the server: unshared documents return 404 to other users, editors cannot delete or re-share, viewers cannot write.
- Persistence across refresh, server restart and function instance: documents, formatting and sharing state live server-side — a JSON file locally, Upstash Redis on Vercel — behind one storage adapter chosen from the environment at boot.
- Export any document as Markdown.
- Validation and error handling on every write path with specific messages surfaced as toasts (empty title, malformed delta, unsafe link protocol, unsupported file type, file too large, duplicate share, wrong password, view-only write attempt).
- **Optimistic concurrency control**: every document carries a `version` number; saves send the last-seen version and the server returns `409 version_conflict` on a stale write, surfacing an inline **Reload latest / Overwrite** banner instead of silently overwriting a teammate's edit.
- Security response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy`), `Cache-Control: no-store` on `/api`, and safe URL validation for document links.
- 15 automated tests, including the full sharing lifecycle, optimistic concurrency conflict detection, unsafe link rejection, security headers, and the Redis backend exercised end to end against a fake Upstash server.
- Polished interaction details: custom styled delete confirmation modal (no `window.confirm`), drag-and-drop `.txt`/`.md` import on the workspace, live word/character/reading-time footer, collaborator count indicators on shared rows, one-click link copy in the Share modal, `Ctrl/Cmd+S` save & `Ctrl/Cmd+K` search shortcuts, flush-before-navigate autosave, dynamic tab titles, and accessible keyboard handling (Escape closes dialogs reliably).

## What is incomplete or partial

- **No real-time collaboration.** No websockets, no presence, no shared cursors. Concurrent saves are protected by optimistic concurrency (`409` conflict banner with Reload / Overwrite), not live CRDT merging.
- **No version history / no undo across sessions.** Undo works within a session only.
- **Auth is seeded and demo-grade.** Three fixed users, one shared password, no sign-up, no password reset, no rate limiting on login.
- **No link-based sharing** (only user-to-user), no comment-only role, no per-document expiry.
- **Storage is one JSON value.** Locally that is `data/db.json`; on Vercel it is a single Redis key holding the whole dataset, written whole on each save. Fine for a review build with a few users, and it is why concurrent writers are last-write-wins. One key per document would be the next step.
- **Document list is not paginated** and search is client-side over the fetched list.
- **`.docx` and attachment uploads are not supported** — deliberately limited to `.txt`/`.md` and stated in the UI.
- **Deployment is prepared but not yet live** until the host account exists. Vercel is the target: import the repo, add an Upstash Redis store from the Storage tab, redeploy (`DEPLOY.md`).
- **The walkthrough video is not recorded yet** — `WALKTHROUGH_SCRIPT.md` is the shot list.

## What another 2–4 hours would add, in order

1. **Real-time presence and co-editing (90 min).** Yjs + websockets with the maintained Quill binding; "2 people viewing" indicators first, then shared cursors.
2. **Version history (45 min).** Append a snapshot per save (capped), with a restore action and a simple diff view.
3. **A production data layer (30 min).** One Redis key per document (or Postgres) instead of one value for the whole dataset, so concurrent writes never contend on the same key.
4. **Hardening (30 min).** Rate limiting on login and import, structured request logging, and a CI workflow that runs `npm test` on push.

Stretch items from the brief that are cheapest after that: role-based permissions beyond viewer/editor (comment-only), and PDF export via the browser's print stylesheet.
