# Deployment

The app is one Node process plus one writable data file. Any container host works; Render's free tier needs no card.

## Render (recommended, free, no card)

`render.yaml` is already in the repository root, so Render can configure everything from it.

This folder is already a git repository with a commit history on `main` and a `.gitignore` that keeps `node_modules` and the local data file out. Once the empty repository exists on GitHub, publishing is two commands:

```bash
git remote add origin https://github.com/<your-username>/ajaia-docs.git
git push -u origin main
```

If you are starting from a plain folder instead, the full sequence is:
   ```bash
   git init && git add . && git commit -m "Ajaia Docs"
   git branch -M main
   git remote add origin https://github.com/<your-username>/ajaia-docs.git
   git push -u origin main
   ```
2. Sign in at <https://render.com> with GitHub (free, no payment details).
3. **New → Blueprint** → choose the repository → **Apply**. Render reads `render.yaml` and creates a Node web service with build `npm install`, start `npm start`, health check `/healthz`.
4. When Render asks for `SESSION_SECRET`, paste a long random string (`openssl rand -hex 32`).
5. Wait for the first deploy (2–3 minutes). The URL looks like `https://ajaia-docs-xxxx.onrender.com`. The first boot seeds the demo data automatically.

Free instances sleep after ~15 minutes of inactivity; the first request afterwards takes a few seconds to wake.

## Alternative: click-through web service

If you would rather not use the blueprint: **New → Web Service** → connect the repo → Runtime **Node** → Build `npm install` → Start `npm start` → Health check path `/healthz` → add env var `SESSION_SECRET`.

## Alternative: Docker anywhere

```bash
docker build -t ajaia-docs .
docker run -p 3000:3000 -e SESSION_SECRET=change-me -v "$PWD/data:/app/data" ajaia-docs
```

Works unchanged on Fly.io, Railway, Koyeb or a VPS. Mount a volume at `/app/data` if you want documents to survive restarts.

## Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `PORT` | set by the host | Defaults to 3000 |
| `SESSION_SECRET` | yes in production | HMAC key for session cookies; rotating it signs everyone out |
| `DATA_FILE` | no | Defaults to `data/db.json` |

## After deploying, check

```bash
curl https://<your-url>/healthz          # {"ok":true,...}
```

Then open the URL, sign in as `alice@ajaia.dev` / `demo1234`, and confirm the two seeded documents and the shared one appear.

## Note on free-tier storage

Free instances usually have an ephemeral filesystem. Documents live in `data/db.json`, so a redeploy or a restart on a fresh container resets the demo to the seeded documents. That is fine for a review build and is called out in `SUBMISSION.md`.
