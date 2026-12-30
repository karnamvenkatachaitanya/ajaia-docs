/**
 * The deployed path: the app running on the KV (Upstash Redis over REST)
 * backend instead of the local JSON file.
 *
 * The tests stand up a tiny HTTP server that speaks Upstash's REST protocol, so
 * the real client, the real adapter and the real Express app are exercised; only
 * the database itself is fake.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createKvStore, createStore, KV_KEY } from '../src/store.js';
import { createApp } from '../server.js';
import { seedData } from '../src/seed.js';

async function startFakeKv() {
  const state = new Map();
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      res.setHeader('Content-Type', 'application/json');
      let args;
      try {
        args = JSON.parse(body);
      } catch {
        res.writeHead(400);
        return res.end(JSON.stringify({ error: 'command must be a JSON array' }));
      }
      const [command, key, value] = args;
      if (command === 'GET') return res.end(JSON.stringify({ result: state.has(key) ? state.get(key) : null }));
      if (command === 'SET') {
        state.set(key, value);
        return res.end(JSON.stringify({ result: 'OK' }));
      }
      res.writeHead(400);
      return res.end(JSON.stringify({ error: `unknown command ${command}` }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    state,
    requests,
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    }),
  };
}

async function boot(baseUrl, sessionSecret = 'test-secret') {
  const store = createKvStore({ url: baseUrl, token: 'test-token', seed: seedData });
  const { app } = createApp({ store, sessionSecret });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  return { store, baseUrl: `http://127.0.0.1:${server.address().port}`, server };
}

test('the KV backend seeds an empty database and round-trips a write', async () => {
  const kv = await startFakeKv();
  try {
    const store = createKvStore({ url: kv.url, token: 'test-token', seed: seedData });
    assert.deepEqual(store.data, {}, 'nothing is read until the first load');

    await store.load();
    assert.equal(store.data.users.length, 3, 'an empty database is seeded');
    assert.equal(store.data.documents.length, 3);
    assert.equal(kv.requests[0].auth, 'Bearer test-token', 'the token is sent as a bearer');

    const doc = {
      id: 'd_kv_written',
      title: 'Written to KV',
      ownerId: 'u_alice',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      updatedBy: 'u_alice',
      delta: { ops: [{ insert: 'hello\n' }] },
      collaborators: [],
    };
    store.data.documents.push(doc);
    store.save();
    await store.flush();
    assert.match(kv.state.get(KV_KEY), /d_kv_written/, 'the write reached the database');

    // A cold start (a second function instance) reads what the first one wrote.
    const cold = createKvStore({ url: kv.url, token: 'test-token', seed: seedData });
    await cold.load();
    assert.ok(cold.data.documents.some((d) => d.id === 'd_kv_written'));
    assert.equal(cold.data.users.length, 3, 'seeding does not run twice');
  } finally {
    await kv.close();
  }
});

test('the app works end to end on the KV backend and survives a cold start', async () => {
  const kv = await startFakeKv();
  const servers = [];
  try {
    const first = await boot(kv.url);
    servers.push(first.server);

    const loginRes = await fetch(`${first.baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: 'u_alice', password: 'demo1234' }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    const created = await fetch(`${first.baseUrl}/api/documents`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Survives a cold start' }),
    });
    assert.equal(created.status, 201);
    const { document: doc } = await created.json();

    // The response is only allowed to end after the write lands: a serverless
    // function can freeze the moment it returns.
    assert.match(kv.state.get(KV_KEY) || '', new RegExp(doc.id), 'the write landed before the response ended');

    // A different instance, as a second request on Vercel may well be.
    const second = await boot(kv.url);
    servers.push(second.server);
    const reread = await fetch(`${second.baseUrl}/api/documents/${doc.id}`, { headers: { Cookie: cookie } });
    assert.equal(reread.status, 200, 'the session cookie and the document both cross instances');
    assert.equal((await reread.json()).document.title, 'Survives a cold start');

    const health = await (await fetch(`${second.baseUrl}/healthz`)).json();
    assert.equal(health.backend, 'kv');
    assert.equal(health.documents, 4, 'three seeded documents plus the new one');
  } finally {
    for (const server of servers) {
      await new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      });
    }
    await kv.close();
  }
});

test('a value the store cannot parse is reported, never overwritten', async () => {
  const kv = await startFakeKv();
  try {
    kv.state.set(KV_KEY, 'this is not json');
    const store = createKvStore({ url: kv.url, token: 'test-token', seed: seedData });
    await assert.rejects(() => store.load(), /refusing to overwrite/);
    assert.equal(kv.state.get(KV_KEY), 'this is not json', 'the unreadable value is left alone');
  } finally {
    await kv.close();
  }
});

test('the backend is chosen from the environment, and DATA_BACKEND=file forces the file store', () => {
  const saved = { ...process.env };
  try {
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.DATA_BACKEND;

    assert.equal(createStore({ file: '/tmp/unused.json', seed: seedData }).backend, 'file');

    process.env.KV_REST_API_URL = 'https://example.upstash.io';
    process.env.KV_REST_API_TOKEN = 'token';
    assert.equal(createStore({ file: '/tmp/unused.json', seed: seedData }).backend, 'kv');

    process.env.DATA_BACKEND = 'file';
    assert.equal(createStore({ file: '/tmp/unused.json', seed: seedData }).backend, 'file');

    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    delete process.env.DATA_BACKEND;
    process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'token';
    assert.equal(createStore({ file: '/tmp/unused.json', seed: seedData }).backend, 'kv');
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});
