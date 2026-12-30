import fs from 'node:fs';
import path from 'node:path';

/**
 * Storage adapters.
 *
 * The rest of the app talks to one small interface and never knows where the
 * bytes live:
 *
 *   store.data          the live data object (users + documents), mutated in place
 *   await store.load()  pull the current snapshot (no-op for the file backend)
 *   store.save()        mark the current data dirty
 *   await store.flush() write now
 *   store.backend       'file' or 'kv'
 *
 * Two backends implement it:
 *
 * - `file`  one JSON file with a debounced, atomic (tmp + rename) write. This is
 *           the local, Docker and Render path, and the one the tests use.
 * - `kv`    Upstash Redis over its REST API. Vercel gives a function a read-only
 *           filesystem and may serve two requests from different instances, so
 *           the whole dataset is one JSON value that each request reads on the
 *           way in and writes on the way out.
 *
 * The backend is picked once at boot from the environment, in `createStore`.
 */

const DB_VERSION = 1;

export const KV_KEY = 'ajaia:docs:db';

function normalize(data) {
  const next = data && typeof data === 'object' ? data : {};
  next.version ??= DB_VERSION;
  next.users ??= [];
  next.documents ??= [];
  return next;
}

// ------------------------------------------------------------------ file

export function createFileStore({ file, seed, writeDelayMs = 150 }) {
  let data;
  let timer = null;
  let writing = Promise.resolve();
  let lastError = null;

  if (fs.existsSync(file)) {
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      lastError = err;
      const backup = `${file}.corrupt-${Date.now()}`;
      fs.copyFileSync(file, backup);
      console.error(`[store] could not parse ${file}, moved a copy to ${backup}; starting from seed`);
      data = seed();
    }
  } else {
    data = seed();
  }
  normalize(data);

  function writeNow() {
    const payload = JSON.stringify(data, null, 2);
    // Serialise writes, but keep the queue usable after a failure: `writing`
    // never rejects, the returned promise carries the error to the caller.
    const attempt = writing.then(async () => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      await fs.promises.writeFile(tmp, payload, 'utf8');
      await fs.promises.rename(tmp, file);
    });
    writing = attempt.catch(() => {});
    return attempt;
  }

  function save() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      writeNow().catch((err) => {
        lastError = err;
        console.error('[store] write failed', err);
      });
    }, writeDelayMs);
    timer.unref?.();
  }

  /** Force an immediate write; used on shutdown and by tests. */
  async function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    await writeNow();
  }

  if (!fs.existsSync(file)) save();

  return {
    backend: 'file',
    remote: false,
    data,
    save,
    flush,
    async load() {
      return false;
    },
    get lastError() {
      return lastError;
    },
  };
}

// -------------------------------------------------------------------- kv

/**
 * Minimal Upstash REST client: POST the command as a JSON array to the database
 * URL with the token as a bearer. No SDK, no extra dependency.
 */
export function createKvClient({ url, token, fetchImpl = globalThis.fetch }) {
  if (!url || !token) {
    throw new Error('[store] the kv backend needs a database URL and token');
  }
  const base = url.replace(/\/+$/, '');

  async function command(args) {
    const res = await fetchImpl(base, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`[store] KV ${args[0]} failed with HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error(`[store] KV ${args[0]} returned a body that is not JSON`);
    }
    if (payload.error) throw new Error(`[store] KV ${args[0]} failed: ${payload.error}`);
    return payload.result;
  }

  return {
    get: (key) => command(['GET', key]),
    set: (key, value) => command(['SET', key, value]),
  };
}

export function createKvStore({ url, token, key = KV_KEY, seed, client, writeDelayMs = 0 }) {
  const kv = client || createKvClient({ url, token });

  // `data` is created once and mutated in place, so callers that captured
  // `store.data` keep a live view after a reload.
  const data = {};
  let timer = null;
  let writing = Promise.resolve();
  let dirty = false;
  let lastError = null;
  let loads = 0;

  function applySnapshot(snapshot) {
    const next = normalize(snapshot);
    for (const existing of Object.keys(data)) delete data[existing];
    Object.assign(data, next);
  }

  function writeNow() {
    if (!dirty) return writing;
    dirty = false;
    const payload = JSON.stringify(data);
    const attempt = writing.then(() => kv.set(key, payload));
    writing = attempt.catch(() => {});
    return attempt.catch((err) => {
      dirty = true;
      lastError = err;
      throw err;
    });
  }

  function save() {
    dirty = true;
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      writeNow().catch((err) => console.error('[store] write failed', err));
    }, writeDelayMs);
    timer.unref?.();
  }

  async function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    await writeNow();
  }

  /**
   * Pull the current snapshot into `data`. On the very first read of an empty
   * database this seeds it, so a fresh Vercel project starts with demo data.
   */
  async function load() {
    const raw = await kv.get(key);
    loads += 1;
    if (raw === null || raw === undefined || raw === '') {
      applySnapshot(seed());
      save();
      await flush();
      return true;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Never overwrite a value we cannot read: that would silently delete
      // every document. Fail the request instead and let a human look.
      throw new Error(`[store] the value at "${key}" is not valid JSON; refusing to overwrite it`);
    }
    applySnapshot(parsed);
    return true;
  }

  return {
    backend: 'kv',
    remote: true,
    key,
    data,
    load,
    save,
    flush,
    get loads() {
      return loads;
    },
    get lastError() {
      return lastError;
    },
  };
}

// -------------------------------------------------------------- selection

/**
 * Pick a backend at boot:
 *
 *   KV_REST_API_URL + KV_REST_API_TOKEN      (Vercel KV / Marketplace Upstash)
 *   UPSTASH_REDIS_REST_URL + ..._TOKEN       (Upstash integration naming)
 *
 * present  -> kv, otherwise file. `DATA_BACKEND=file` forces the file store even
 * when the variables exist, which is handy when `vercel env pull` has put
 * production credentials in `.env.local`.
 */
export function createStore({ file, seed, writeDelayMs, kv } = {}) {
  const forced = (process.env.DATA_BACKEND || '').trim().toLowerCase();
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  const useKv = Boolean(kv?.client) || (forced !== 'file' && Boolean(url && token));

  if (useKv) {
    return createKvStore({ url, token, seed, writeDelayMs, ...kv });
  }
  return createFileStore({ file, seed, writeDelayMs });
}
