# Walkthrough video — shot list (3–5 minutes)

Record with Loom or a screen recorder, unlisted. Keep it to one take if you can; the structure below is roughly 4 minutes. Have two browser windows ready: one signed in as Alice, one as Bob.

## 0:00 — What it is (20s)
"This is Ajaia Docs, a lightweight collaborative editor. Node and Express on the server, Quill in the browser, with a small storage adapter — a JSON file locally and Upstash Redis on Vercel. Two runtime dependencies, no build step. It's live at the URL in the submission."

## 0:20 — Sign in and the document list (30s)
Show the sign-in screen: "Three seeded accounts, one demo password, because identity isn't the interesting part of this brief."
Sign in as Alice. Point out:
- "Owned by me" versus "Shared with me" as separate sections.
- The role badges: Owner here, Can view on Bob's document.
- The preview line and last-edited time on each card.

## 0:50 — Create, format, autosave, reload (60s)
Click **New document**, rename it to "Launch notes", then format:
- type a line, make it an H1
- a line of **bold** and *italic*
- a bulleted list, then a numbered list
Pause on the "All changes saved" indicator. Then **reload the page** and show the formatting is intact.
"This is the core claim of the build: formatting survives a refresh, because I store Quill's delta rather than HTML."

## 1:50 — Import (30s)
Back to the document list, click **Import file**, choose a `.md` file.
"Import supports .txt and .md, one megabyte, and that limit is stated next to the button and enforced on the server. Markdown headings, lists and bold become real formatting, and a leading `#` heading becomes the title — otherwise the filename does."
Show the imported document.

## 2:20 — Sharing, both sides (60s)
On the imported document click **Share**: grant Bob "Can edit", show the role dropdown and remove button.
Switch to the second window signed in as **Bob**: the document appears under "Shared with me" with a "Can edit" badge. Open it, edit it, show it saves.
Then sign in as Alice and open Bob's "Design review" document: the view-only banner, no toolbar, no save.
"Access is enforced on the server, not hidden in the UI: an unshared document returns 404 to another user so it doesn't leak that it exists, editors can't delete or re-share, viewers can't write."

## 3:20 — AI workflow (45s)
"Most of the first draft of this code was AI-generated, and that's the point of the role. Three things I changed: I dropped the upload middleware and a Markdown library in favour of about 200 lines of tested conversion code, because two dependencies is a smaller surface than five. I vendored Quill instead of loading it from a CDN. And I fixed two bugs that only showed up when I looked at the product: previews concatenating headings into body text, and Markdown import producing empty paragraph gaps."
"Verification: fifteen automated tests, including the whole sharing lifecycle against the real HTTP API, optimistic concurrency conflict detection (409), unsafe link rejection, security headers, and the Redis backend tested against a fake Upstash server, plus a scripted browser run that types into the editor, waits for the save, reloads, and fails if the text is gone."

## 4:05 — What I cut and what's next (30s)
"Deliberately cut: real-time co-editing, version history, link sharing, docx import, pagination. Real-time is the big one — I already added optimistic concurrency (a version on every save, 409 on a stale write, and an inline Reload / Overwrite banner) so two people can't silently overwrite each other. With another two hours I'd add Yjs for real co-editing, version snapshots, and one Redis key per document (or Postgres) so concurrent writers never touch the same key."

## Close
"README has setup, API and screenshots; ARCHITECTURE has the tradeoffs; SUBMISSION lists exactly what's done and what isn't."

---

## Before recording, check
- [ ] Deployed URL loads and `/healthz` returns ok.
- [ ] Demo data is the seed (delete `data/db.json` and restart if you edited it while testing).
- [ ] Browser zoom at 100%, no personal tabs or notifications visible.
- [ ] Second window signed in as Bob before you start, so switching is quick.
