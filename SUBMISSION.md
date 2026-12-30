# SUBMISSION — Ajaia Docs

Candidate: Karnam Venkata Chaitanya · venkatachaitanyakarnam@gmail.com

## Links to fill in before submitting

| Item | Value |
| --- | --- |
| Live product URL | _pending deployment — the repository is Vercel-ready; see `DEPLOY.md` for the exact import → add Redis → redeploy steps_ |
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
npm test                     # 13 tests
```

## What is working end to end

- Create a document, rename it inline, edit with rich text, autosave, and reopen it after a refresh — verified in a real browser, with the typed text asserted after a page reload.
- Rich text: bold, italic, underline, strikethrough, H1–H3, bulleted and numbered lists, blockquote, code block, links. Stored as a Quill delta, so formatting survives every save and reload.
- Import a `.txt` or `.md` file as a new editable document. Markdown headings, lists, bold/italic and links become real formatting; a leading `#` heading becomes the title, otherwise the filename does. Supported types are stated in the header and enforced server-side (1 MB limit).
- Sharing: one owner per document; the owner grants a seeded user **view** or **edit** access, changes the role, or removes access. "Owned by me" and "Shared with me" are separate sections with visible role badges. Access is enforced on the server: unshared documents return 404 to other users, editors cannot delete or re-share, viewers cannot write.
- Persistence across refresh, server restart and function instance: documents, formatting and sharing state live server-side — a JSON file locally, Upstash Redis on Vercel — behind one storage adapter chosen from the environment at boot.
- Export any document as Markdown.
- Validation and error handling on every write path with specific messages surfaced as toasts (empty title, malformed delta, unsupported file type, file too large, duplicate share, wrong password, view-only write attempt).
- 13 automated tests, including the full sharing lifecycle against the real HTTP API and the Redis backend exercised end to end against a fake Upstash server (cold-start read, write-before-response, unreadable value left alone).
- A designed interface rather than a prototype: one type scale, one accent colour, Inter vendored locally, sidebar workspace navigation, row-based document list with previews and roles, first-run empty states, and a finished sharing dialog. Every screen was checked in a real browser at 1440×900.

## What is incomplete or partial

- **No real-time collaboration.** No websockets, no presence, no conflict resolution. Two people editing one document overwrite each other, last write wins. This is the biggest gap and the one I would fix first.
- **No version history / no undo across sessions.** Undo works within a session only.
- **Auth is seeded and demo-grade.** Three fixed users, one shared password, no sign-up, no password reset, no rate limiting on login.
- **No link-based sharing** (only user-to-user), no comment-only role, no per-document expiry.
- **Storage is one JSON value.** Locally that is `data/db.json`; on Vercel it is a single Redis key holding the whole dataset, written whole on each save. Fine for a review build with a few users, and it is why concurrent writers are last-write-wins. One key per document would be the next step.
- **Document list is not paginated** and search is client-side over the fetched list.
- **`.docx` and attachment uploads are not supported** — deliberately limited to `.txt`/`.md` and stated in the UI.
- **Deployment is prepared but not yet live** until the host account exists. Vercel is the target: import the repo, add an Upstash Redis store from the Storage tab, redeploy (`DEPLOY.md`).
- **The walkthrough video is not recorded yet** — `WALKTHROUGH_SCRIPT.md` is the shot list.

## What another 2–4 hours would add, in order

1. **Optimistic concurrency (45 min).** A `version` on every document; a save with a stale version returns 409 and the client offers "reload" or "overwrite". Removes the worst multi-user failure for very little code, and I would add the test that proves it.
2. **Real-time presence and co-editing (90 min).** Yjs + websockets with the maintained Quill binding; "2 people viewing" indicators first, then shared cursors.
3. **Version history (45 min).** Append a snapshot per save (capped), with a restore action and a simple diff view.
4. **A production data layer (30 min).** One Redis key per document instead of one value for the whole dataset, plus optimistic concurrency so two writers cannot clobber each other.
5. **Hardening (30 min).** Rate limiting on login and import, structured request logging, `helmet`-style headers, and a CI workflow that runs `npm test` on push.

Stretch items from the brief that are cheapest after that: role-based permissions beyond viewer/editor (comment-only), and PDF export via the browser's print stylesheet.
