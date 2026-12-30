# AI workflow note

This build was produced in a single timeboxed session with an AI coding agent (Claude, running in an agentic workspace with shell, filesystem and a headless browser) directed by me. Below is what that looked like, including the parts where I overrode it.

## Where AI materially sped things up

- **Scaffolding the full stack in one pass.** Express routes, the JSON store, session handling, the Quill wiring and the client views were generated as a coherent first draft in well under an hour. That is the part where the mechanical surface is large and the decisions are already made.
- **The conversion layer.** Markdown → Quill delta and delta → Markdown, including inline marks, lists, code fences and the blank-line rules that keep exported Markdown valid. This is fiddly, well-specified work that is easy to get subtly wrong and easy to test.
- **Test generation.** The sharing-lifecycle test (create → share → read as the other user → permission downgrade → delete) was written quickly and then extended by me with the negative cases: 404 instead of 403 for unshared documents, editor cannot re-share, viewer cannot write.
- **Visual verification loop.** The agent drove a real Chrome, scripted the flows, captured screenshots and checked them. Two real bugs surfaced this way: card previews concatenated headings into body text with no separator, and imported Markdown produced large empty paragraph gaps. Both were fixed and re-shot.

## What I changed or rejected

- **Rejected a Markdown library and an upload middleware.** The first pass pulled in `multer` for the single-file upload. It added a dependency with a known advisory and a middleware surface we barely use, so I had it replaced with a ~60-line multipart parser in `src/multipart.js`, covered by the import test. Same reasoning for Markdown: `marked` would have produced HTML that then had to be converted to a delta anyway, so the conversion is written directly and unit tested.
- **Rejected CDN-loaded Quill.** The default suggestion was a `<script src="https://cdn...">` tag. Vendoring `quill.js` and `quill.snow.css` into `public/vendor/` removes a network dependency from every page load and makes the app work offline and behind a locked-down review environment.
- **Rejected storing HTML.** An early draft stored sanitized HTML per document. That loses formatting intent and makes export lossy; the delta is the editor's own model, so it is what gets stored.
- **Corrected the Markdown import.** The first version emitted an empty paragraph for every blank line in the source, which looked wrong in the editor and inflated the delta. Blank lines are separators, not content, so they are now dropped on import and re-inserted on export only where Markdown requires them (between different block kinds).
- **Corrected the preview text.** The first preview builder joined ops with no separator, so a heading ran straight into the body ("Q1 Product Roadmap Owner: Alice Chen…"). It now separates blocks and is covered by a unit test.
- **Rejected the first interface wholesale.** The initial build worked but looked like a prototype: default greys, no type scale, a grid of cards that read as links. I had it replaced with a small design system (tokens for palette, type and spacing, Inter vendored locally, sidebar navigation, row-based list, first-run empty state, a finished sharing dialog) rather than tweaking colours. Two follow-on bugs came out of that pass and were fixed: the document title was duplicated inside the body because the seed content repeated it as an H1 (now the title is its own field and a leading `#` heading in an imported file becomes the title), and a hand-rolled Quill toolbar rendered broken, so the library's own toolbar is used and restyled.
- **Rejected the AI's first deployment plan.** It proposed a serverless/Vercel route that would have needed a rewrite of the file store. A single Node process with one data file deploys to Render's free tier with a blueprint file and no code changes, which is the right trade for a review build.

## How correctness was verified

- **Automated tests** (`npm test`, 9 tests): the full sharing lifecycle against the real HTTP API, validation and auth failures, a Markdown import that must produce real formatting and persist, rejection of unsupported file types, plus converter unit tests including a Markdown round trip.
- **Visual verification in a real browser**: every flow was driven end to end in headless Chrome and screenshotted (sign-in, list, editor, share dialog, import, recipient's view, view-only). The screenshots in `screenshots/` are from that run, not mockups.
- **Persistence was asserted, not assumed**: the browser script types into the editor, waits for the autosave state to return to "All changes saved", reloads the page, and fails the run if the typed text is missing.
- **Manual review of the diff** for access control: every route that touches a document goes through one `loadDoc` helper with `read`/`write`/`own` levels, so the checks cannot drift between endpoints.

## What I would tell a reviewer about AI use

AI wrote most of the first draft of the code and all of the boilerplate. The judgment calls that shaped the result (dependency minimalism, delta storage, 404-over-403 for unshared documents, which features to cut) were made deliberately and are documented in `ARCHITECTURE.md`. The failure modes I watched for were plausible-but-wrong code: a validation path that silently accepted a malformed delta instead of returning 400 (caught by a test), and a "saved" indicator that lied (caught by the reload assertion).
