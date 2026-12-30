import express from 'express';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStore } from './src/store.js';
import { seedData, DEMO_PASSWORD } from './src/seed.js';
import { hashPassword, verifyPassword, signSession, verifySession } from './src/auth.js';
import { markdownToDelta, plainTextToDelta, deltaToMarkdown, deltaToText } from './src/markdown.js';
import { parseMultipart } from './src/multipart.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const LIMITS = {
  title: 200,
  deltaBytes: 1_000_000,
  uploadBytes: 1024 * 1024,
};

const UPLOAD_TYPES = new Map([
  ['.txt', 'text/plain'],
  ['.md', 'text/markdown'],
  ['.markdown', 'text/markdown'],
]);

export function createApp(options = {}) {
  const dataFile = options.dataFile || process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json');
  const sessionSecret = options.sessionSecret || process.env.SESSION_SECRET || 'dev-only-insecure-secret';
  const store = options.store || createStore({ file: dataFile, seed: seedData });
  const { data } = store;

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  const findUser = (id) => data.users.find((u) => u.id === id) || null;
  const publicUser = (u) => (u ? { id: u.id, name: u.name, email: u.email, color: u.color } : null);

  function fail(res, status, code, message, details) {
    return res.status(status).json({ error: { code, message, ...(details ? { details } : {}) } });
  }

  // ------------------------------------------------------- storage adapter
  // The file backend keeps the data in this process, so a request needs nothing
  // extra. The KV backend does not: each request pulls the current snapshot
  // before it runs, and its writes have to land before the response ends,
  // because a serverless function can freeze the moment it returns.
  if (store.remote) {
    app.use(['/api', '/healthz'], (req, res, next) => {
      store.load().then(
        () => {
          const end = res.end;
          let ended = false;
          res.end = function endAfterFlush(...args) {
            if (ended) return res;
            ended = true;
            store
              .flush()
              .catch((err) => console.error('[store] flush failed', err))
              .then(() => end.apply(res, args));
            return res;
          };
          next();
        },
        (err) => {
          console.error('[store] load failed', err);
          fail(res, 503, 'storage_unavailable', 'Could not reach the document store. Try again in a moment.');
        }
      );
    });
  }

  // ---------------------------------------------------------------- auth
  function sessionUser(req) {
    const raw = req.cookies?.sid;
    const id = verifySession(raw, sessionSecret);
    return id ? findUser(id) : null;
  }

  function requireUser(req, res, next) {
    const user = sessionUser(req);
    if (!user) return fail(res, 401, 'unauthenticated', 'Sign in to continue.');
    req.user = user;
    next();
  }

  app.post('/api/login', (req, res) => {
    const { userId, password } = req.body || {};
    if (typeof userId !== 'string' || typeof password !== 'string') {
      return fail(res, 400, 'invalid_request', 'Choose an account and enter its password.');
    }
    const user = findUser(userId);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return fail(res, 401, 'invalid_credentials', 'That password does not match this account.');
    }
    res.cookie('sid', signSession(user.id, sessionSecret), {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
    });
    return res.json({ user: publicUser(user) });
  });

  app.post('/api/logout', (req, res) => {
    res.clearCookie('sid', { path: '/' });
    res.status(204).end();
  });

  // Seeded account list for the sign-in screen (no credentials in the payload).
  app.get('/api/users/public', (req, res) => {
    res.json({ users: data.users.map(publicUser) });
  });

  app.get('/api/me', (req, res) => {
    const user = sessionUser(req);
    if (!user) return fail(res, 401, 'unauthenticated', 'Not signed in.');
    return res.json({ user: publicUser(user), demoPassword: DEMO_PASSWORD });
  });

  // Directory used by the share picker. A real product would scope this to a
  // workspace; for a seeded demo everyone is in one workspace.
  app.get('/api/users', requireUser, (req, res) => {
    res.json({ users: data.users.map(publicUser) });
  });

  // ----------------------------------------------------------- documents
  function roleFor(doc, userId) {
    if (doc.ownerId === userId) return 'owner';
    const collab = doc.collaborators.find((c) => c.userId === userId);
    return collab ? collab.role : null;
  }

  function accessibleDocs(user) {
    return data.documents.filter((doc) => roleFor(doc, user.id) !== null);
  }

  function summary(doc, user) {
    const role = roleFor(doc, user.id);
    const owner = findUser(doc.ownerId);
    const lastEditor = findUser(doc.updatedBy) || owner;
    return {
      id: doc.id,
      title: doc.title,
      role,
      version: doc.version ?? 1,
      owner: publicUser(owner),
      updatedAt: doc.updatedAt,
      updatedBy: publicUser(lastEditor),
      preview: deltaToText(doc.delta),
      collaboratorCount: doc.collaborators.length,
      sharedWithMe: role !== 'owner',
    };
  }

  function detail(doc, user) {
    return {
      ...summary(doc, user),
      delta: doc.delta,
      createdAt: doc.createdAt,
      canEdit: roleFor(doc, user.id) === 'owner' || roleFor(doc, user.id) === 'editor',
      collaborators: doc.collaborators.map((c) => ({
        user: publicUser(findUser(c.userId)),
        role: c.role,
        addedAt: c.addedAt,
      })),
    };
  }

  function validateTitle(value) {
    if (typeof value !== 'string') return { error: 'Document title must be text.' };
    const title = value.replace(/\s+/g, ' ').trim();
    if (!title) return { error: 'Document title cannot be empty.' };
    if (title.length > LIMITS.title) return { error: `Document title must be ${LIMITS.title} characters or fewer.` };
    return { title };
  }

  function isSafeLink(raw) {
    if (typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('/') || trimmed.startsWith('#')) return true;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
    } catch {
      return false;
    }
  }

  function validateDelta(value) {
    if (!value || typeof value !== 'object' || !Array.isArray(value.ops)) {
      return { error: 'Document content must be a Quill delta with an ops array.' };
    }
    for (const op of value.ops) {
      if (!op || typeof op !== 'object' || !('insert' in op)) {
        return { error: 'Every delta operation needs an insert.' };
      }
      if (typeof op.insert !== 'string' && typeof op.insert !== 'object') {
        return { error: 'Delta inserts must be text or embeds.' };
      }
      if (op.attributes?.link !== undefined && !isSafeLink(op.attributes.link)) {
        return { error: 'Links must use http, https, mailto, or a relative path.' };
      }
    }
    if (Buffer.byteLength(JSON.stringify(value)) > LIMITS.deltaBytes) {
      return { error: 'Document is too large to save (limit 1 MB of formatted text).' };
    }
    return { delta: value };
  }

  function loadDoc(req, res, need = 'read') {
    const doc = data.documents.find((d) => d.id === req.params.id);
    if (!doc) {
      fail(res, 404, 'not_found', 'That document does not exist.');
      return null;
    }
    const role = roleFor(doc, req.user.id);
    if (role === null) {
      // Do not leak the existence of documents the user cannot see.
      fail(res, 404, 'not_found', 'That document does not exist.');
      return null;
    }
    if (need === 'write' && role !== 'owner' && role !== 'editor') {
      fail(res, 403, 'forbidden', 'You have view-only access to this document.');
      return null;
    }
    if (need === 'own' && role !== 'owner') {
      fail(res, 403, 'forbidden', 'Only the owner can do that.');
      return null;
    }
    req.doc = doc;
    req.role = role;
    return doc;
  }

  app.get('/api/documents', requireUser, (req, res) => {
    const docs = accessibleDocs(req.user).map((doc) => summary(doc, req.user));
    docs.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    res.json({
      owned: docs.filter((d) => d.role === 'owner'),
      shared: docs.filter((d) => d.role !== 'owner'),
    });
  });

  app.post('/api/documents', requireUser, (req, res) => {
    const raw = req.body?.title ?? 'Untitled document';
    const { title, error } = validateTitle(raw);
    if (error) return fail(res, 400, 'invalid_title', error);
    let delta = { ops: [{ insert: '\n' }] };
    if (req.body?.delta !== undefined) {
      const checked = validateDelta(req.body.delta);
      if (checked.error) return fail(res, 400, 'invalid_delta', checked.error);
      delta = checked.delta;
    }
    const now = new Date().toISOString();
    const doc = {
      id: `d_${crypto.randomUUID()}`,
      title,
      version: 1,
      ownerId: req.user.id,
      createdAt: now,
      updatedAt: now,
      updatedBy: req.user.id,
      delta,
      collaborators: [],
    };
    data.documents.push(doc);
    store.save();
    res.status(201).json({ document: detail(doc, req.user) });
  });

  app.get('/api/documents/:id', requireUser, (req, res) => {
    if (!loadDoc(req, res)) return;
    res.json({ document: detail(req.doc, req.user) });
  });

  app.patch('/api/documents/:id', requireUser, (req, res) => {
    if (!loadDoc(req, res, 'write')) return;
    const body = req.body || {};
    const currentVersion = req.doc.version ?? 1;
    if (body.version !== undefined) {
      if (!Number.isInteger(body.version) || body.version < 1) {
        return fail(res, 400, 'invalid_version', 'Document version must be a positive integer.');
      }
      if (body.version !== currentVersion) {
        const editor = findUser(req.doc.updatedBy);
        return fail(
          res,
          409,
          'version_conflict',
          `${editor?.name || 'Someone else'} updated this document. Reload to see their changes or overwrite them.`,
          { currentVersion, updatedBy: publicUser(editor), updatedAt: req.doc.updatedAt }
        );
      }
    }
    let changed = false;

    if (body.title !== undefined) {
      const { title, error } = validateTitle(body.title);
      if (error) return fail(res, 400, 'invalid_title', error);
      req.doc.title = title;
      changed = true;
    }
    if (body.delta !== undefined) {
      const { delta, error } = validateDelta(body.delta);
      if (error) return fail(res, 400, 'invalid_delta', error);
      req.doc.delta = delta;
      changed = true;
    }
    if (!changed) return fail(res, 400, 'nothing_to_update', 'Provide a title or delta to update.');

    req.doc.version = currentVersion + 1;
    req.doc.updatedAt = new Date().toISOString();
    req.doc.updatedBy = req.user.id;
    store.save();
    res.json({ document: detail(req.doc, req.user) });
  });

  app.delete('/api/documents/:id', requireUser, (req, res) => {
    if (!loadDoc(req, res, 'own')) return;
    data.documents = data.documents.filter((d) => d.id !== req.doc.id);
    store.save();
    res.status(204).end();
  });

  // -------------------------------------------------------------- sharing
  app.post('/api/documents/:id/collaborators', requireUser, (req, res) => {
    if (!loadDoc(req, res, 'own')) return;
    const { userId, role } = req.body || {};
    if (typeof userId !== 'string') return fail(res, 400, 'invalid_request', 'Pick a person to share with.');
    if (role !== 'viewer' && role !== 'editor') {
      return fail(res, 400, 'invalid_role', 'Role must be "viewer" or "editor".');
    }
    if (userId === req.user.id) return fail(res, 400, 'invalid_request', 'You already own this document.');
    if (!findUser(userId)) return fail(res, 404, 'not_found', 'That person is not in this workspace.');
    if (req.doc.collaborators.some((c) => c.userId === userId)) {
      return fail(res, 409, 'already_shared', 'This document is already shared with that person.');
    }
    req.doc.collaborators.push({ userId, role, addedAt: new Date().toISOString(), addedBy: req.user.id });
    req.doc.updatedAt = new Date().toISOString();
    req.doc.updatedBy = req.user.id;
    store.save();
    res.status(201).json({ document: detail(req.doc, req.user) });
  });

  app.patch('/api/documents/:id/collaborators/:userId', requireUser, (req, res) => {
    if (!loadDoc(req, res, 'own')) return;
    const { role } = req.body || {};
    if (role !== 'viewer' && role !== 'editor') {
      return fail(res, 400, 'invalid_role', 'Role must be "viewer" or "editor".');
    }
    const collab = req.doc.collaborators.find((c) => c.userId === req.params.userId);
    if (!collab) return fail(res, 404, 'not_found', 'That person does not have access.');
    collab.role = role;
    store.save();
    res.json({ document: detail(req.doc, req.user) });
  });

  app.delete('/api/documents/:id/collaborators/:userId', requireUser, (req, res) => {
    if (!loadDoc(req, res, 'own')) return;
    const before = req.doc.collaborators.length;
    req.doc.collaborators = req.doc.collaborators.filter((c) => c.userId !== req.params.userId);
    if (req.doc.collaborators.length === before) {
      return fail(res, 404, 'not_found', 'That person does not have access.');
    }
    store.save();
    res.status(204).end();
  });

  // --------------------------------------------------------------- import
  // One file per request, read as a raw body so the app needs no upload middleware.
  const rawUpload = express.raw({
    type: 'multipart/form-data',
    limit: LIMITS.uploadBytes + 64 * 1024,
  });

  app.post('/api/import', requireUser, rawUpload, (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
      return fail(res, 400, 'no_file', 'Choose a .txt or .md file to import.');
    }
    const part = parseMultipart(req.body, req.headers['content-type']);
    if (part.error) return fail(res, 400, 'invalid_upload', part.error);
    if (part.field !== 'file') return fail(res, 400, 'invalid_upload', 'Expected a "file" field.');

    const filename = part.filename || 'upload';
    const ext = path.extname(filename).toLowerCase();
    if (!UPLOAD_TYPES.has(ext)) {
      return fail(res, 415, 'unsupported_type', `Unsupported file type "${ext || 'unknown'}". Upload a .txt or .md file.`);
    }
    if (part.data.length > LIMITS.uploadBytes) {
      return fail(res, 413, 'file_too_large', 'That file is larger than the 1 MB import limit.');
    }
    const text = part.data.toString('utf8');
    if (text.includes('\u0000')) {
      return fail(res, 415, 'unsupported_type', 'That file does not look like plain text.');
    }
    let body = text;
    let titleSource = path.basename(filename, ext).replace(/[_-]+/g, ' ').trim();
    if (ext !== '.txt') {
      // A leading markdown H1 is the document's title, not its first line of content.
      const headingMatch = /^\s*#\s+(.+?)\s*(?:\r?\n|$)/.exec(body);
      if (headingMatch) {
        titleSource = headingMatch[1].trim();
        body = body.slice(headingMatch[0].length);
      }
    }
    const delta = ext === '.txt' ? plainTextToDelta(body) : markdownToDelta(body);
    const { title } = validateTitle(titleSource || 'Imported document');
    const now = new Date().toISOString();
    const doc = {
      id: `d_${crypto.randomUUID()}`,
      title: title.slice(0, LIMITS.title),
      version: 1,
      ownerId: req.user.id,
      createdAt: now,
      updatedAt: now,
      updatedBy: req.user.id,
      delta,
      collaborators: [],
    };
    data.documents.push(doc);
    store.save();
    res.status(201).json({ document: detail(doc, req.user) });
  });

  // --------------------------------------------------------------- export
  app.get('/api/documents/:id/export.md', requireUser, (req, res) => {
    if (!loadDoc(req, res)) return;
    const slug = req.doc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'document';
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.md"`);
    res.send(deltaToMarkdown(req.doc.delta));
  });

  // --------------------------------------------------------------- health
  app.get('/healthz', (req, res) => {
    res.json({ ok: true, backend: store.backend, users: data.users.length, documents: data.documents.length });
  });

  // ---------------------------------------------------------------- static
  // On Vercel the CDN serves public/ before the function is reached; this is
  // the same files for local runs and any container host.
  app.use(
    express.static(path.join(__dirname, 'public'), {
      extensions: ['html'],
      setHeaders(res, filePath) {
        if (/[\\/](vendor|fonts)[\\/]/.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  app.use((req, res) => fail(res, 404, 'not_found', 'No such endpoint.'));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err?.type === 'entity.too.large' || err?.type === 'request.entity.too.large') {
      return fail(res, 413, 'payload_too_large', 'That request body is too large.');
    }
    if (err instanceof SyntaxError && 'body' in err) {
      return fail(res, 400, 'invalid_json', 'Request body is not valid JSON.');
    }
    console.error('[server] unhandled error', err);
    return fail(res, 500, 'internal_error', 'Something went wrong on our side.');
  });

  return { app, store };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const { app, store } = createApp();
  const port = Number(process.env.PORT || 3000);
  const server = app.listen(port, () => {
    console.log(`Ajaia Docs listening on http://localhost:${port} (store: ${store.backend})`);
  });
  const shutdown = async (signal) => {
    console.log(`\n[server] ${signal} received, flushing store`);
    await store.flush();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

/**
 * Vercel detects an Express entry point at the project root. This default export
 * gives that detection a handler to call, while building the app on first use so
 * that importing this module (as the tests and `api/index.js` do) never creates a
 * second store or writes a data file.
 */
let detectedApp = null;
export default function handler(req, res) {
  detectedApp ??= createApp().app;
  detectedApp(req, res);
}

export { hashPassword };
