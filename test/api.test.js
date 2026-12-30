import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createApp } from '../server.js';

let server;
let baseUrl;
let dataFile;

before(async () => {
  dataFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ajaia-test-')), 'db.json');
  const { app } = createApp({ dataFile, sessionSecret: 'test-secret' });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(path.dirname(dataFile), { recursive: true, force: true });
});

async function login(userId, password = 'demo1234') {
  const res = await fetch(`${baseUrl}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, password }),
  });
  assert.equal(res.status, 200, 'login should succeed');
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return cookie;
}

const call = (cookie, path, options = {}) =>
  fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      Cookie: cookie,
      ...(options.body && typeof options.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });

test('the whole sharing lifecycle: create, edit, share, read as the other user', async () => {
  const alice = await login('u_alice');
  const bob = await login('u_bob');

  // create
  const created = await call(alice, '/api/documents', {
    method: 'POST',
    body: JSON.stringify({ title: 'Roadmap draft' }),
  });
  assert.equal(created.status, 201);
  const { document: doc } = await created.json();
  assert.equal(doc.title, 'Roadmap draft');
  assert.equal(doc.role, 'owner');

  // edit with formatting
  const delta = {
    ops: [
      { insert: 'Heading' },
      { insert: '\n', attributes: { header: 1 } },
      { insert: 'bold', attributes: { bold: true } },
      { insert: ' and plain\n' },
      { insert: 'item' },
      { insert: '\n', attributes: { list: 'bullet' } },
    ],
  };
  const patched = await call(alice, `/api/documents/${doc.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ delta }),
  });
  assert.equal(patched.status, 200);

  // a second user cannot see it yet
  const hidden = await call(bob, `/api/documents/${doc.id}`);
  assert.equal(hidden.status, 404, 'unshared documents must not leak to other users');

  // share as editor
  const shared = await call(alice, `/api/documents/${doc.id}/collaborators`, {
    method: 'POST',
    body: JSON.stringify({ userId: 'u_bob', role: 'editor' }),
  });
  assert.equal(shared.status, 201);

  // now bob can read it, with formatting intact
  const bobView = await call(bob, `/api/documents/${doc.id}`);
  assert.equal(bobView.status, 200);
  const bobDoc = (await bobView.json()).document;
  assert.equal(bobDoc.role, 'editor');
  assert.equal(bobDoc.canEdit, true);
  assert.deepEqual(bobDoc.delta, delta, 'formatting must survive the round trip');

  // and it shows up in his "shared with me" list, not his owned list
  const list = await (await call(bob, '/api/documents')).json();
  assert.ok(list.shared.some((d) => d.id === doc.id));
  assert.ok(!list.owned.some((d) => d.id === doc.id));

  // an editor may edit but may not delete or re-share
  const editAsBob = await call(bob, `/api/documents/${doc.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title: 'Roadmap draft v2' }),
  });
  assert.equal(editAsBob.status, 200);
  assert.equal((await call(bob, `/api/documents/${doc.id}`, { method: 'DELETE' })).status, 403);
  const reshare = await call(bob, `/api/documents/${doc.id}/collaborators`, {
    method: 'POST',
    body: JSON.stringify({ userId: 'u_carol', role: 'viewer' }),
  });
  assert.equal(reshare.status, 403, 'only the owner can change access');

  // a viewer may read but not write
  await call(alice, `/api/documents/${doc.id}/collaborators/u_bob`, {
    method: 'PATCH',
    body: JSON.stringify({ role: 'viewer' }),
  });
  const viewerWrite = await call(bob, `/api/documents/${doc.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title: 'nope' }),
  });
  assert.equal(viewerWrite.status, 403);

  // owner deletes
  assert.equal((await call(alice, `/api/documents/${doc.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await call(alice, `/api/documents/${doc.id}`)).status, 404);
});

test('validation and auth errors are rejected with useful messages', async () => {
  const alice = await login('u_alice');

  const badTitle = await call(alice, '/api/documents', {
    method: 'POST',
    body: JSON.stringify({ title: '   ' }),
  });
  assert.equal(badTitle.status, 400);
  assert.match((await badTitle.json()).error.message, /cannot be empty/i);

  const badDelta = await call(alice, '/api/documents', {
    method: 'POST',
    body: JSON.stringify({ title: 'x', delta: { ops: [{ nope: 1 }] } }),
  });
  assert.equal(badDelta.status, 400);

  const badRole = await call(alice, '/api/documents/d_roadmap/collaborators', {
    method: 'POST',
    body: JSON.stringify({ userId: 'u_carol', role: 'admin' }),
  });
  assert.equal(badRole.status, 400);

  const selfShare = await call(alice, '/api/documents/d_roadmap/collaborators', {
    method: 'POST',
    body: JSON.stringify({ userId: 'u_alice', role: 'editor' }),
  });
  assert.equal(selfShare.status, 400);

  const anon = await fetch(`${baseUrl}/api/documents`);
  assert.equal(anon.status, 401);

  const wrongPassword = await fetch(`${baseUrl}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 'u_alice', password: 'hunter2' }),
  });
  assert.equal(wrongPassword.status, 401);
});

test('importing a markdown file creates an editable document with formatting', async () => {
  const alice = await login('u_alice');
  const markdown = '# Imported notes\n\nSome **bold** text and a list:\n\n- first point\n- second point\n';

  const form = new FormData();
  form.append('file', new Blob([markdown], { type: 'text/markdown' }), 'notes-draft.md');

  const res = await call(alice, '/api/import', { method: 'POST', body: form });
  assert.equal(res.status, 201);
  const { document: doc } = await res.json();
  assert.equal(doc.title, 'Imported notes', 'a leading H1 becomes the title, not the filename');
  assert.equal(doc.role, 'owner');

  const ops = doc.delta.ops;
  assert.equal(ops[0].insert, 'Some ', 'the H1 is removed from the body');
  assert.ok(!ops.some((op) => op.attributes?.header === 1), 'no duplicate heading in the body');
  assert.ok(
    ops.some((op) => op.insert === 'bold' && op.attributes?.bold === true),
    'bold markdown becomes bold formatting'
  );
  assert.ok(
    ops.some((op) => op.insert === '\n' && op.attributes?.list === 'bullet'),
    'dash lists become bullet lists'
  );

  // it persists: a fresh read returns the same content
  const reread = await (await call(alice, `/api/documents/${doc.id}`)).json();
  assert.deepEqual(reread.document.delta, doc.delta);
});

test('unsupported upload types are rejected with a clear message', async () => {
  const alice = await login('u_alice');
  const form = new FormData();
  form.append('file', new Blob(['%PDF-1.4'], { type: 'application/pdf' }), 'resume.pdf');
  const res = await call(alice, '/api/import', { method: 'POST', body: form });
  assert.equal(res.status, 415);
  assert.match((await res.json()).error.message, /\.txt or \.md/i);
});

test('optimistic concurrency rejects stale writes with 409', async () => {
  const alice = await login('u_alice');
  const bob = await login('u_bob');

  const created = await call(alice, '/api/documents', {
    method: 'POST',
    body: JSON.stringify({ title: 'Concurrent doc' }),
  });
  assert.equal(created.status, 201);
  const { document: doc } = await created.json();
  assert.equal(doc.version, 1);

  await call(alice, `/api/documents/${doc.id}/collaborators`, {
    method: 'POST',
    body: JSON.stringify({ userId: 'u_bob', role: 'editor' }),
  });

  // Alice saves v1 -> v2
  const aliceSave = await call(alice, `/api/documents/${doc.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title: 'Alice edit', version: 1 }),
  });
  assert.equal(aliceSave.status, 200);
  const aliceDoc = (await aliceSave.json()).document;
  assert.equal(aliceDoc.version, 2);

  // Bob tries to save with stale v1 -> 409 conflict
  const stale = await call(bob, `/api/documents/${doc.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title: 'Bob stale edit', version: 1 }),
  });
  assert.equal(stale.status, 409);
  const stalePayload = await stale.json();
  assert.equal(stalePayload.error.code, 'version_conflict');
  assert.equal(stalePayload.error.details.currentVersion, 2);

  // Bob saves with current v2 -> succeeds as v3
  const fresh = await call(bob, `/api/documents/${doc.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title: 'Bob fresh edit', version: 2 }),
  });
  assert.equal(fresh.status, 200);
  assert.equal((await fresh.json()).document.version, 3);

  await call(alice, `/api/documents/${doc.id}`, { method: 'DELETE' });
});

test('unsafe link protocols are rejected and security headers are present', async () => {
  const alice = await login('u_alice');

  const unsafe = await call(alice, '/api/documents', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Link test',
      delta: { ops: [{ insert: 'click', attributes: { link: 'javascript:alert(1)' } }, { insert: '\n' }] },
    }),
  });
  assert.equal(unsafe.status, 400);
  assert.match((await unsafe.json()).error.message, /http, https, mailto/i);

  const safe = await call(alice, '/api/documents', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Safe link test',
      delta: { ops: [{ insert: 'Ajaia', attributes: { link: 'https://example.com' } }, { insert: '\n' }] },
    }),
  });
  assert.equal(safe.status, 201);
  assert.equal(safe.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(safe.headers.get('x-frame-options'), 'DENY');
  assert.equal(safe.headers.get('cache-control'), 'no-store');
  const { document: doc } = await safe.json();
  await call(alice, `/api/documents/${doc.id}`, { method: 'DELETE' });
});
