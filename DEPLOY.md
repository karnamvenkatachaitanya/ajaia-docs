# Deployment

Two paths, same code: **Vercel** (recommended — free, no card, and the expected host for a Node/Express app) or any **container host** (Render, Docker, Fly). Local development is unchanged: `npm install && npm start` runs the JSON-file store with no configuration.

The difference between the two is only where the data lives. Vercel gives a function a read-only filesystem and may serve two requests from different instances, so documents go to Redis (Upstash, installed from the Vercel Marketplace). The storage adapter in `src/store.js` picks its backend once at boot:

- `KV_REST_API_URL` **and** `KV_REST_API_TOKEN` set → Redis over its REST API.
- otherwise → the JSON file (`data/db.json`), which is what local development, Docker and Render use.

Nothing else in the app changes between the two.

## Vercel

`api/index.js` exports the same Express app that `server.js` starts locally, and `vercel.json` rewrites every path to that one function. `public/` is served by Vercel's CDN.

### Steps, in the order you will do them

1. **Push the repository to GitHub** (public, branch `main`).
2. **Sign in at <https://vercel.com> with GitHub.** The Hobby plan needs no card.
3. **Add New → Project → import the repository.** Leave the framework preset on **Other** and do not set a build command or output directory: there is no build step, Vercel compiles `api/index.js` as a function and serves `public/` statically. Click **Deploy** (the first deployment goes straight to production).
4. The app is now live but **not yet persisting**: with no Redis attached it falls back to the JSON file, which the function cannot write. Do step 5 before you rely on it.
5. **Add the database.** In the project, open the **Storage** tab → **Create Database** (or **Marketplace**) → **Upstash Redis** → free plan → **Connect** it to this project and select all environments. Vercel injects the credentials as environment variables.
6. **Confirm the variables** under **Settings → Environment Variables**. Depending on how the integration names them you will see either
   - `KV_REST_API_URL` + `KV_REST_API_TOKEN` (the Vercel KV naming), or
   - `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (the Marketplace naming).

   Both are supported; there is nothing to change in the code. Also add `SESSION_SECRET` with any long random string (`openssl rand -hex 32`).
7. **Redeploy** so the new variables reach the function: **Deployments → ⋯ → Redeploy**. Environment variables only apply to deployments created after they exist.
8. **Check it:**

   ```bash
   curl https://<your-project>.vercel.app/healthz
   # {"ok":true,"backend":"kv","users":3,"documents":3}
   ```

   `backend` must read `kv`. If it reads `file`, the variables are missing or the redeploy did not happen. Then open the URL, sign in as `alice@ajaia.dev` / `demo1234`, edit a document, reload twice: the first request of a fresh instance seeds the demo data into Redis.

### Vercel CLI alternative

Add the Redis database from the dashboard first (step 5), because the Marketplace integration is what creates the credentials.

```bash
npm i -g vercel
vercel login
vercel link                       # create or link the project
vercel env add SESSION_SECRET production
vercel env add KV_REST_API_URL production      # from the Upstash database's REST credentials
vercel env add KV_REST_API_TOKEN production
vercel deploy --prod
```

`vercel env pull` writes the same variables into `.env.local`, which lets you run the app locally against the deployed database. Set `DATA_BACKEND=file` in that shell when you would rather keep using the local JSON file.

### What this costs, and its limits

- Vercel Hobby and the Upstash free plan both need no card. Upstash free covers 10,000 commands a day; this app uses one read per API request plus one write when something changed (a full pass through every screen in the screenshot script cost 50 commands). Comfortably inside the free tier for a review.
- The whole dataset is a single Redis key (`ajaia:docs:db`) written whole on each save, so two concurrent writers are last-write-wins. That matches the app's existing single-writer assumption and is fine for a review build; see `ARCHITECTURE.md` for what a production data layer would look like.
- Functions run in one region; the default is fine for a demo.

## Render (alternative, free, no card)

`render.yaml` in the repository root defines the service.

1. Push the repository to GitHub.
2. In Render: **New → Blueprint**, pick the repository, **Apply**.
3. When prompted, set `SESSION_SECRET` to a long random string. Render provides `PORT`.
4. First boot seeds the demo data. The free instance sleeps after inactivity, so the first request after a pause takes a few seconds.

Click-through alternative: **New → Web Service** → build `npm install`, start `npm start`, health check path `/healthz`.

Render has a persistent disk only on paid plans, so on the free tier the JSON file is reset by a redeploy. Attach an Upstash Redis database to the service and set the two KV variables instead if you want the free instance to keep its data.

## Docker

```bash
docker build -t ajaia-docs .
docker run -p 3000:3000 -e SESSION_SECRET=change-me -v "$PWD/data:/app/data" ajaia-docs
```

Works unchanged on Fly.io, Railway, Koyeb or a VPS. Mount a volume at `/app/data` so documents survive restarts, or set the KV variables and let it use Redis.

## Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `PORT` | set by the host | Defaults to 3000 |
| `SESSION_SECRET` | yes in production | HMAC key for session cookies; rotating it signs everyone out |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | for the Vercel path | Upstash REST URL and token; presence selects the Redis backend |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | alternative names | Accepted instead of the two above |
| `DATA_BACKEND` | no | `file` forces the JSON store even when the KV variables exist; `kv` forces Redis |
| `DATA_FILE` | no | File backend only. Defaults to `data/db.json` |

## After deploying, check

```bash
curl https://<your-url>/healthz                      # {"ok":true,"backend":"kv"|"file",...}
```

Then in the browser: sign in as `alice@ajaia.dev` / `demo1234`, open *Q1 Product Roadmap*, type, wait for **Saved**, reload. Sign in as `bob@ajaia.dev` to see the same document under *Shared with me* with an edit badge. On Vercel, reloading twice is enough to prove Redis is carrying the data between function instances.
