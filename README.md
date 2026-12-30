# Ajaia Docs

A lightweight collaborative document editor: create, rename, format, import, share and reopen documents. Built for the Ajaia AI-Native Full Stack Developer assignment.

![Document list](screenshots/02-document-list.png)

## What it does

- **Documents**: create, rename inline, edit with rich text, autosave (with optimistic concurrency conflict detection), reopen after a refresh. Live word/character count and reading time in the editor footer.
- **Rich text**: bold, italic, underline, strikethrough, H1–H3, bulleted and numbered lists, blockquote, code block, links (validated against safe `http`/`https`/`mailto`/relative protocols).
- **Import**: upload or drag-and-drop a `.txt` or `.md` file and it becomes a new editable document. Markdown headings, lists, bold/italic and links become real formatting; a leading `#` heading becomes the document title, otherwise the filename does. Limit: 1 MB per file.
- **Sharing**: every document has one owner; the owner grants another seeded user **view** or **edit** access, with one-click link copying. The document list separates "Owned by me" from "Shared with me", labels each document with your role, and shows collaborator counts on shared documents you own.
- **Persistence**: documents and sharing state are stored server-side, so a refresh (or a server restart, or a different function instance) keeps content, formatting and access. Locally that is a JSON file; on Vercel it is Redis (Upstash) behind the same storage adapter, chosen from the environment at boot.
- **Export**: any document can be downloaded as Markdown.

Supported import types are stated in the UI (next to the Import button) and enforced on the server: `.txt`, `.md`, `.markdown`.

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Server | Node 20+ / Express 4 | Smallest thing that deploys anywhere, including a free host with no card |
| Editor | Quill 2 (vendored in `public/vendor/`) | Mature rich-text editing; vendored so the app has no CDN dependency and works offline |
| Storage | One adapter, two backends (`src/store.js`): a JSON file locally, Upstash Redis over REST on Vercel | Zero setup for a reviewer, and a serverless host with a read-only filesystem still persists |
| Client | Vanilla JS, no build step | `npm start` is the whole build; nothing to compile before review |
| UI | Hand-written CSS with design tokens, Inter (vendored) | No framework, no utility-class build; the whole visual system is one readable file |
| Auth | Seeded users + signed HTTP-only session cookie | Demonstrates real ownership/role logic without an identity provider |
| Tests | `node:test` + `fetch` | No test framework dependency; exercises the real HTTP API |

Only two runtime dependencies: `express` and `cookie-parser`. Everything else (multipart upload parsing, Markdown conversion, Markdown export) is in `src/` and unit tested.

## Run locally

```bash
npm install
npm start
# open http://localhost:3000
```

Requirements: Node 20 or newer. Nothing else. There is no build step.

```bash
npm run dev     # same server with --watch
npm test        # unit + API tests
```

Environment variables (all optional):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATA_FILE` | `data/db.json` | Where the JSON store lives |
| `SESSION_SECRET` | dev-only value | HMAC key for session cookies. **Set this in production.** |
| `KV_REST_API_URL` + `KV_REST_API_TOKEN` | none | Set by the Redis store attached to a Vercel project. When present the app uses Redis instead of the file. `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` work too. |
| `DATA_BACKEND` | none | `file` forces the JSON store even when the KV variables exist; `kv` forces Redis |

## Seeded accounts

The sign-in screen lists the three seeded users; all use the password **`demo1234`**.

| User | Email | Starts with |
| --- | --- | --- |
| Alice Chen | alice@ajaia.dev | Owner of "Q1 Product Roadmap" and "Welcome to Ajaia Docs"; viewer on Bob's design review |
| Bob Martinez | bob@ajaia.dev | Owner of "Design review — document list"; editor on Alice's roadmap |
| Carol Nair | carol@ajaia.dev | No documents, so she is the clean account to share *to* |

To see sharing from both sides: sign in as **Alice**, open *Q1 Product Roadmap*, click **Share** and note Bob already has "Can edit". Sign out, sign in as **Bob**: the same document appears under *Shared with me* with a "Can edit" badge, and the "Design review" document is under *Owned by me*. Sign in as **Alice** and open *Design review — document list* to see the view-only state.

The store is seeded on first boot. To reset it, delete `data/db.json` and restart.

## Project layout

```
server.js              Express app, routes, validation, access checks (exports createApp for tests)
api/index.js           Vercel function entry: the same Express app, exported as the handler
vercel.json            Rewrites every path to that function and bundles public/ with it
src/store.js           Storage adapter: JSON file (local) or Upstash Redis over REST (Vercel)
src/auth.js            scrypt password hashing, HMAC session tokens
src/seed.js            Seeded users and documents
src/markdown.js        Markdown -> Quill delta import, delta -> Markdown export, previews
src/multipart.js       Minimal multipart/form-data parser for the single-file upload
public/                index.html, app.js, styles.css, vendored Quill
test/                  API tests (sharing lifecycle, validation, import), KV backend tests, converter tests
scripts/shoot.mjs      Screenshot capture against a running server
screenshots/           Product screenshots used in this README
```

## API

All endpoints are JSON. Authentication is the `sid` cookie set by `POST /api/login`.

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/login` | `{userId, password}` → sets session cookie |
| `POST` | `/api/logout` | Clears the cookie |
| `GET` | `/api/me` | Current user |
| `GET` | `/api/users` | Workspace directory (for the share picker) |
| `GET` | `/api/documents` | `{owned: [...], shared: [...]}` |
| `POST` | `/api/documents` | `{title?, delta?}` → creates |
| `GET` | `/api/documents/:id` | Full document, including your role and `canEdit` |
| `PATCH` | `/api/documents/:id` | `{title?, delta?}` — owner or editor only |
| `DELETE` | `/api/documents/:id` | Owner only |
| `POST` | `/api/documents/:id/collaborators` | `{userId, role}` — owner only, `role` is `viewer` or `editor` |
| `PATCH` | `/api/documents/:id/collaborators/:userId` | `{role}` — owner only |
| `DELETE` | `/api/documents/:id/collaborators/:userId` | Owner only |
| `POST` | `/api/import` | `multipart/form-data`, one `file` field, `.txt`/`.md`, max 1 MB |
| `GET` | `/api/documents/:id/export.md` | Downloads the document as Markdown |
| `GET` | `/healthz` | Liveness + store counts |

Errors use `{ "error": { "code", "message" } }` with 400/401/403/404/409/413/415 status codes. Documents you cannot access return 404 rather than 403, so the API does not leak their existence.

## Tests

```bash
npm test
```

Fifteen tests, no external services (the KV tests run against a fake Upstash REST server started inside the test):

- **Sharing lifecycle** (`test/api.test.js`): create → edit with formatting → confirm a second user cannot see it → share as editor → the second user reads it with formatting intact and sees it under *Shared with me* → editor can edit but cannot delete or re-share → downgrade to viewer blocks writes → owner deletes.
- **Optimistic concurrency & hardening** (`test/api.test.js`): stale `version` writes return `409 version_conflict` with current version metadata; `javascript:` links are rejected; `X-Content-Type-Options`, `X-Frame-Options`, and `Cache-Control: no-store` headers are verified.
- **Validation and auth**: empty titles, malformed deltas, invalid roles, sharing with yourself, unauthenticated requests, wrong password.
- **Import**: a Markdown upload becomes a document whose title comes from the filename and whose bold text and dash lists become real formatting, and the result persists.
- **Unsupported uploads**: a `.pdf` is rejected with a message naming the supported types.
- **The KV backend** (`test/kv.test.js`): seeds an empty database on first read, round-trips a write, sends the token as a bearer, proves a save lands before the response ends, proves a second instance (a cold start) reads what the first one wrote, refuses to overwrite a value it cannot parse, and checks the backend selection from the environment.
- **Converter units** (`test/markdown.test.js`): headings/lists/inline marks, code fences, plain text, Markdown round trip, previews.

## Screenshots

| | |
| --- | --- |
| Sign in (seeded accounts) | ![](screenshots/01-sign-in.png) |
| Document list, owned vs shared | ![](screenshots/02-document-list.png) |
| Editor with formatting | ![](screenshots/03-editor.png) |
| Sharing dialog | ![](screenshots/04-sharing.png) |
| Typed text after a page reload | ![](screenshots/05-persisted-after-reload.png) |
| Markdown import | ![](screenshots/06-imported-document.png) |
| The recipient's view | ![](screenshots/07-shared-with-me.png) |
| View-only access | ![](screenshots/08-view-only.png) |
| First-run empty state | ![](screenshots/09-empty-state.png) |

Animated walkthrough of the same flows: `screenshots/demo.gif`

The interface uses one type scale and one accent colour on a warm neutral surface, with the tokens defined at the top of `public/styles.css`. The document list is a workspace: sidebar filters for all / owned / shared documents, rows with a preview and your role, and a first-run empty state for a brand new account.

Regenerate them against a running server:

```bash
npm start
BASE_URL=http://127.0.0.1:3000 node scripts/shoot.mjs   # needs puppeteer-core + Chrome
```

## Deployment

**Vercel** is the target this is built for: `api/index.js` exports the same Express app as a function, `vercel.json` rewrites every path to it, and documents live in Redis (Upstash, installed from the Vercel Marketplace) because a function's filesystem is read-only. Free, no card.

Import the repository into Vercel, add an Upstash Redis store from the project's **Storage** tab, confirm `KV_REST_API_URL` / `KV_REST_API_TOKEN` (or the `UPSTASH_REDIS_REST_*` pair) reached the environment, then redeploy so the function picks them up. `/healthz` reports which backend is live:

```bash
curl https://<your-project>.vercel.app/healthz
# {"ok":true,"backend":"kv","users":3,"documents":3}
```

`DEPLOY.md` has the exact click path, the `vercel` CLI commands, the Render blueprint for a container host, and a Docker one-liner. Local development does not change: with no KV variables set, the app writes `data/db.json` exactly as before.

On a host with an ephemeral filesystem and no Redis, a redeploy or a restart resets the demo to the seeded documents. That is the one reason to attach the store.
