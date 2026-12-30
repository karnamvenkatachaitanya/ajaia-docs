/* Ajaia Docs — client. Plain JS, no build step: one static file. */
(() => {
  'use strict';

  const app = document.getElementById('app');
  const toastRoot = document.getElementById('toast-root');

  const state = {
    me: null,
    users: [],
    docs: { owned: [], shared: [] },
    doc: null,
    quill: null,
    view: 'boot',
    search: '',
    filter: 'all',
    dirty: false,
    saving: false,
    saveTimer: null,
    pendingTitle: null,
    saveEpoch: 0,
    hashListenerBound: false,
    conflict: null,
    activeModalEsc: null,
  };

  // ------------------------------------------------------------- utilities
  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const initials = (name) =>
    String(name || '?')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join('');

  function timeAgo(iso) {
    const then = new Date(iso).getTime();
    if (!Number.isFinite(then)) return '';
    const secs = Math.max(1, Math.round((Date.now() - then) / 1000));
    if (secs < 60) return 'just now';
    const mins = Math.round(secs / 60);
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    if (days < 30) return `${days}d ago`;
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  const icon = {
    doc: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
    search: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.4-3.4"/></svg>',
    plus: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    upload: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
    back: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    check: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
    close: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
    trash: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/></svg>',
    people: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 19v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V19"/><circle cx="9" cy="7" r="3.2"/><path d="M22 19v-1.5a4 4 0 0 0-3-3.85"/><path d="M16.5 4.2a3.2 3.2 0 0 1 0 5.6"/></svg>',
    logout: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
    eye: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
    link: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
    warn: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
  };

  function docStats(quill) {
    if (!quill) return { words: 0, chars: 0, minutes: 0 };
    const text = quill.getText().trim();
    if (!text) return { words: 0, chars: 0, minutes: 0 };
    const words = text.split(/\s+/).filter(Boolean).length;
    const chars = text.length;
    const minutes = Math.max(1, Math.ceil(words / 220));
    return { words, chars, minutes };
  }

  function updateStats() {
    const el = app.querySelector('#doc-stats');
    if (!el || !state.quill) return;
    const { words, chars, minutes } = docStats(state.quill);
    if (!words) {
      el.textContent = '0 words';
      return;
    }
    el.textContent = `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'} · ${chars.toLocaleString()} chars · ${minutes} min read`;
  }

  function confirmDialog({ title, message, confirmLabel = 'Delete', danger = true }) {
    return new Promise((resolve) => {
      closeModal();
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `
        <div class="modal modal-compact" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-desc">
          <div class="modal-head">
            <div>
              <h3 id="confirm-title">${esc(title)}</h3>
              <p class="modal-sub" id="confirm-desc">${esc(message)}</p>
            </div>
            <button class="icon-btn" id="confirm-close" type="button" aria-label="Close">${icon.close}</button>
          </div>
          <div class="modal-body confirm-actions">
            <button class="btn" id="confirm-cancel" type="button">Cancel</button>
            <button class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" id="confirm-ok" type="button">${esc(confirmLabel)}</button>
          </div>
        </div>`;
      document.body.appendChild(backdrop);

      const finish = (ok) => {
        closeModal();
        resolve(ok);
      };
      const onEsc = (event) => {
        if (event.key === 'Escape') finish(false);
      };
      state.activeModalEsc = onEsc;
      document.addEventListener('keydown', onEsc);
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) finish(false);
      });
      backdrop.querySelector('#confirm-close').addEventListener('click', () => finish(false));
      backdrop.querySelector('#confirm-cancel').addEventListener('click', () => finish(false));
      backdrop.querySelector('#confirm-ok').addEventListener('click', () => finish(true));
      backdrop.querySelector('#confirm-cancel').focus();
    });
  }

  function toast(message, kind = 'info', ttl) {
    const el = document.createElement('div');
    el.className = `toast${kind === 'error' ? ' error' : ''}`;
    el.textContent = message;
    toastRoot.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity 160ms ease';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 180);
    }, ttl || (kind === 'error' ? 6000 : 3200));
    return el;
  }

  async function api(path, options = {}) {
    const opts = { ...options, headers: { ...(options.headers || {}) } };
    if (opts.body && !(opts.body instanceof FormData)) {
      opts.headers['Content-Type'] = 'application/json';
      if (typeof opts.body !== 'string') opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, opts);
    if (res.status === 204) return null;
    let payload = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    if (!res.ok) {
      const err = new Error(payload?.error?.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = payload?.error?.code;
      throw err;
    }
    return payload;
  }

  function avatar(user, size = '') {
    return `<span class="avatar${size ? ` ${size}` : ''}" style="background:${esc(user?.color || '#4b46c9')}" title="${esc(user?.name || '')}">${esc(initials(user?.name))}</span>`;
  }

  function rolePill(role) {
    if (role === 'owner') return '<span class="pill pill-owner">Owner</span>';
    if (role === 'editor') return '<span class="pill pill-editor">Can edit</span>';
    return '<span class="pill pill-viewer">Can view</span>';
  }

  // ----------------------------------------------------------------- login
  function renderLogin(message) {
    state.view = 'login';
    document.title = 'Sign in — Ajaia Docs';
    app.className = '';
    app.innerHTML = `
      <div class="login-shell">
        <div class="login-panel">
          <aside class="login-aside">
            <div class="brand"><span class="brand-mark">A</span><span class="brand-name">Ajaia Docs</span></div>
            <div>
              <h2>Documents that stay in sync with the team.</h2>
              <ul class="login-points">
                <li>${icon.check} Rich text editing that saves as you type</li>
                <li>${icon.check} Import .txt and .md files as editable drafts</li>
                <li>${icon.check} Share with view or edit access, and see who has it</li>
              </ul>
            </div>
            <div class="login-aside-foot">Seeded demo workspace · 3 accounts</div>
          </aside>
          <div class="login-main">
            <h1>Sign in</h1>
            <p class="lede">Pick a seeded account to review the editor, import and sharing flows.</p>
            <div class="account-list" id="account-list">
              ${(state.users.length ? state.users : [])
                .map(
                  (user) => `
                <button class="account" data-user="${esc(user.id)}" type="button">
                  ${avatar(user, 'avatar-lg')}
                  <span class="account-meta">
                    <span class="account-name">${esc(user.name)}</span>
                    <span class="account-email">${esc(user.email)}</span>
                  </span>
                  <span class="account-check">${icon.check}</span>
                </button>`
                )
                .join('')}
            </div>
            <form class="login-form" id="login-form">
              <label class="field-label" for="password">Password</label>
              <input class="input" id="password" type="password" value="demo1234" autocomplete="current-password" />
              <button class="btn btn-primary btn-lg login-submit" id="login-submit" type="submit" disabled>Continue</button>
            </form>
            <p class="login-note">All seeded accounts use the password <code>demo1234</code>.</p>
            ${message ? `<div class="form-error">${esc(message)}</div>` : ''}
          </div>
        </div>
      </div>`;

    let selected = null;
    const submit = app.querySelector('#login-submit');
    app.querySelectorAll('.account').forEach((btn) => {
      btn.addEventListener('click', () => {
        selected = btn.dataset.user;
        app.querySelectorAll('.account').forEach((b) => b.classList.toggle('selected', b === btn));
        submit.disabled = false;
      });
    });
    app.querySelector('#login-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!selected) return;
      submit.disabled = true;
      submit.textContent = 'Signing in…';
      try {
        await api('/api/login', { method: 'POST', body: { userId: selected, password: app.querySelector('#password').value } });
        await boot();
      } catch (err) {
        toast(err.message, 'error');
        submit.disabled = false;
        submit.textContent = 'Continue';
      }
    });
  }

  // ------------------------------------------------------------- dashboard
  const FILTER_TITLES = {
    all: ['All documents', 'documents you can open'],
    owned: ['Owned by me', 'documents you created'],
    shared: ['Shared with me', 'documents other people gave you access to'],
  };

  function renderDashboard() {
    state.view = 'dashboard';
    state.doc = null;
    state.quill = null;
    state.conflict = null;
    document.title = 'Ajaia Docs';
    app.className = '';
    const total = state.docs.owned.length + state.docs.shared.length;
    const [title, phrase] = FILTER_TITLES[state.filter] || FILTER_TITLES.all;
    const count = state.filter === 'owned' ? state.docs.owned.length : state.filter === 'shared' ? state.docs.shared.length : total;

    app.innerHTML = `
      <div class="shell" id="drop-zone">
        <aside class="sidebar">
          <div class="brand"><span class="brand-mark">A</span><span class="brand-name">Ajaia Docs</span></div>
          <nav class="sidebar-nav" aria-label="Workspace navigation">
            <div class="nav-label">Workspace</div>
            <button type="button" class="nav-item${state.filter === 'all' ? ' active' : ''}" data-filter="all"${state.filter === 'all' ? ' aria-current="page"' : ''}>${icon.doc} All documents <span class="badge-count">${total}</span></button>
            <button type="button" class="nav-item${state.filter === 'owned' ? ' active' : ''}" data-filter="owned"${state.filter === 'owned' ? ' aria-current="page"' : ''}>${icon.doc} Owned <span class="badge-count">${state.docs.owned.length}</span></button>
            <button type="button" class="nav-item${state.filter === 'shared' ? ' active' : ''}" data-filter="shared"${state.filter === 'shared' ? ' aria-current="page"' : ''}>${icon.people} Shared with me <span class="badge-count">${state.docs.shared.length}</span></button>
          </nav>
          <div class="sidebar-foot">
            <button type="button" class="user-chip" id="sign-out" title="Sign out">${avatar(state.me)}<span class="user-chip-meta"><span class="user-chip-name">${esc(state.me.name)}</span><span class="user-chip-email">${esc(state.me.email)}</span></span>${icon.logout}</button>
          </div>
        </aside>
        <main class="workspace">
          <header class="workspace-head">
            <div class="search-wrap">${icon.search}<input class="input" id="search" placeholder="Search documents" aria-label="Search documents" value="${esc(state.search)}" /><kbd class="search-kbd" aria-hidden="true">⌘K</kbd></div>
            <div class="spacer"></div>
            <div class="head-actions">
              <span class="import-hint">Import <strong>.txt</strong> or <strong>.md</strong>, up to 1 MB</span>
              <button class="btn" id="import-btn" type="button">${icon.upload} Import</button>
              <button class="btn btn-primary" id="new-doc" type="button">${icon.plus} New document</button>
            </div>
          </header>
          <div class="content">
            <div class="content-head">
              <div>
                <h2>${esc(title)}</h2>
                <p>${count} ${phrase} · signed in as ${esc(state.me.email)}</p>
              </div>
            </div>
            <div id="lists"></div>
          </div>
        </main>
        <div class="drop-overlay" id="drop-overlay" aria-hidden="true">
          <div class="drop-card">
            ${icon.upload}
            <strong>Drop a .txt or .md file to import</strong>
            <span>Creates a new editable document (max 1 MB)</span>
          </div>
        </div>
      </div>
      <input type="file" id="file-input" accept=".txt,.md,.markdown,text/plain,text/markdown" hidden />`;

    renderLists();
    app.querySelector('#new-doc').addEventListener('click', createDocument);
    app.querySelector('#sign-out').addEventListener('click', signOut);
    app.querySelectorAll('[data-filter]').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.filter = btn.dataset.filter;
        renderDashboard();
      })
    );
    const search = app.querySelector('#search');
    search.addEventListener('input', () => {
      state.search = search.value;
      renderLists();
    });
    const fileInput = app.querySelector('#file-input');
    app.querySelector('#import-btn').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      if (fileInput.files && fileInput.files[0]) importFile(fileInput.files[0]);
      fileInput.value = '';
    });

    // Drag-and-drop file import anywhere on the workspace.
    const zone = app.querySelector('#drop-zone');
    let dragDepth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    zone.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth += 1;
      zone.classList.add('is-dragging');
    });
    zone.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    });
    zone.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) zone.classList.remove('is-dragging');
    });
    zone.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      zone.classList.remove('is-dragging');
      const file = e.dataTransfer.files?.[0];
      if (file) importFile(file);
    });
  }

  function emptyState({ title, copy, action }) {
    return `<div class="empty-state">
      <div class="empty-icon">${icon.doc}</div>
      <div class="empty-title">${esc(title)}</div>
      <p class="empty-copy">${esc(copy)}</p>
      ${action || ''}
    </div>`;
  }

  function previewText(doc) {
    const preview = doc.preview || '';
    if (!preview) return 'Empty document';
    const title = (doc.title || '').toLowerCase();
    if (title && preview.toLowerCase().startsWith(title)) {
      const rest = preview.slice(title.length).replace(/^[\s·\-—]+/, '');
      return rest || preview;
    }
    return preview;
  }

  function docRow(doc) {
    const owner = doc.role === 'owner'
      ? (doc.collaboratorCount > 0 ? `<span class="doc-row-shared" title="Shared with ${doc.collaboratorCount}">${icon.people} ${doc.collaboratorCount}</span>` : '')
      : `<span class="doc-row-owner">${esc(doc.owner?.name || '')}</span>`;
    return `
      <div class="doc-row" data-doc="${esc(doc.id)}" role="button" tabindex="0">
        <span class="doc-row-icon">${icon.doc}</span>
        <span class="doc-row-main">
          <span class="doc-row-title">${esc(doc.title)}</span>
          <span class="doc-row-preview">${esc(previewText(doc))}</span>
        </span>
        <span class="doc-row-side">
          ${owner}
          ${rolePill(doc.role)}
          <span class="doc-row-time">${esc(timeAgo(doc.updatedAt))}</span>
          ${
            doc.role === 'owner'
              ? `<button class="icon-btn doc-row-delete" data-delete="${esc(doc.id)}" title="Delete document" type="button" aria-label="Delete ${esc(doc.title)}">${icon.trash}</button>`
              : '<span class="doc-row-delete" style="width:28px"></span>'
          }
        </span>
      </div>`;
  }

  function renderLists() {
    const host = app.querySelector('#lists');
    if (!host) return;
    const needle = state.search.trim().toLowerCase();
    const match = (doc) =>
      !needle || doc.title.toLowerCase().includes(needle) || (doc.preview || '').toLowerCase().includes(needle);
    const owned = state.docs.owned.filter(match);
    const shared = state.docs.shared.filter(match);

    const blocks = [];
    const nothingAtAll = !needle && state.docs.owned.length === 0 && state.docs.shared.length === 0;
    if (nothingAtAll && state.filter === 'all') {
      host.innerHTML = `<div class="empty-state empty-first">
        <div class="empty-icon">${icon.doc}</div>
        <div class="empty-title">No documents yet</div>
        <p class="empty-copy">Create a blank document, or import a .txt or .md file and it becomes an editable draft.</p>
        <div class="empty-actions">
          <button class="btn btn-primary" data-empty-new type="button">${icon.plus} New document</button>
          <button class="btn" data-empty-import type="button">${icon.upload} Import a file</button>
        </div>
      </div>`;
      host.querySelectorAll('[data-empty-new]').forEach((btn) => btn.addEventListener('click', createDocument));
      host.querySelectorAll('[data-empty-import]').forEach((btn) =>
        btn.addEventListener('click', () => app.querySelector('#import-btn').click())
      );
      return;
    }
    if (state.filter !== 'shared') {
      blocks.push(`
        <section class="section">
          <div class="section-head"><h3>Owned by me</h3><span class="badge-count">${owned.length}</span></div>
          ${
            owned.length
              ? `<div class="doc-list">${owned.map(docRow).join('')}</div>`
              : emptyState({
                  title: needle ? 'No matches in your documents' : 'No documents yet',
                  copy: needle
                    ? 'Try a different word, or clear the search.'
                    : 'Create a blank document, or import a .txt or .md file to turn it into an editable draft.',
                  action: needle ? '' : `<button type="button" class="btn btn-primary" data-empty-new>${icon.plus} New document</button>`,
                })
          }
        </section>`);
    }
    if (state.filter !== 'owned') {
      blocks.push(`
        <section class="section">
          <div class="section-head"><h3>Shared with me</h3><span class="badge-count">${shared.length}</span></div>
          ${
            shared.length
              ? `<div class="doc-list">${shared.map(docRow).join('')}</div>`
              : emptyState({
                  title: needle ? 'No matches in shared documents' : 'Nothing shared with you yet',
                  copy: needle
                    ? 'Try a different word, or clear the search.'
                    : 'When a teammate shares a document it appears here, labelled with the access you have.',
                })
          }
        </section>`);
    }
    host.innerHTML = blocks.join('');

    host.querySelectorAll('.doc-row').forEach((row) => {
      const open = () => {
        location.hash = `#/doc/${row.dataset.doc}`;
      };
      row.addEventListener('click', (event) => {
        if (event.target.closest('[data-delete]')) return;
        open();
      });
      row.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      });
    });
    host.querySelectorAll('[data-delete]').forEach((btn) => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation();
        const id = btn.dataset.delete;
        const doc = [...state.docs.owned, ...state.docs.shared].find((d) => d.id === id);
        const ok = await confirmDialog({
          title: 'Delete document?',
          message: `"${doc?.title || 'This document'}" will be permanently deleted for you and any collaborators.`,
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!ok) return;
        try {
          await api(`/api/documents/${id}`, { method: 'DELETE' });
          state.docs.owned = state.docs.owned.filter((d) => d.id !== id);
          renderDashboard();
          toast('Document deleted');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
    host.querySelectorAll('[data-empty-new]').forEach((btn) => btn.addEventListener('click', createDocument));
  }

  async function createDocument() {
    try {
      const { document } = await api('/api/documents', { method: 'POST', body: { title: 'Untitled document' } });
      location.hash = `#/doc/${document.id}`;
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function importFile(file) {
    const form = new FormData();
    form.append('file', file);
    const pending = toast(`Importing ${file.name}…`, 'info', 30000);
    try {
      const { document } = await api('/api/import', { method: 'POST', body: form });
      pending.remove();
      toast(`Imported "${document.title}"`);
      location.hash = `#/doc/${document.id}`;
    } catch (err) {
      pending.remove();
      toast(err.message, 'error');
    }
  }

  async function signOut() {
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    state.me = null;
    state.docs = { owned: [], shared: [] };
    await loadUsersForLogin();
    renderLogin();
  }

  async function loadUsersForLogin() {
    try {
      const res = await fetch('/api/users/public');
      if (res.ok) state.users = (await res.json()).users;
    } catch {
      /* the login screen still renders without the account list */
    }
  }

  // ---------------------------------------------------------------- editor
  function setSaveState(kind, text) {
    const el = app.querySelector('#save-state');
    if (!el) return;
    el.dataset.state = kind;
    el.innerHTML = `<span class="save-dot"></span>${esc(text)}`;
  }

  function renderEditor() {
    const doc = state.doc;
    state.view = 'editor';
    state.conflict = null;
    document.title = `${doc.title} — Ajaia Docs`;
    app.className = '';
    const people = [doc.owner, ...doc.collaborators.map((c) => c.user)].filter(Boolean);
    const stack = people
      .slice(0, 3)
      .map((person) => avatar(person, 'avatar-sm'))
      .join('');
    const ownerLabel = doc.role === 'owner' ? 'Owned by you' : `Owned by ${doc.owner?.name || 'someone'}`;
    const lastEditorLabel = doc.updatedBy?.name ? ` by ${doc.updatedBy.name}` : '';
    const collaboratorLabel =
      doc.collaborators.length === 1 ? '1 collaborator' : `${doc.collaborators.length} collaborators`;

    app.innerHTML = `
      <div class="doc-shell">
        <header class="doc-bar">
          <button class="back-link" id="back" type="button">${icon.back} Documents</button>
          <div class="spacer"></div>
          ${
            doc.canEdit
              ? '<span class="save-state" id="save-state" data-state="saved"><span class="save-dot"></span>Saved</span>'
              : '<span class="pill pill-viewer pill-no-dot">View only</span>'
          }
          <button class="btn btn-ghost" id="export" type="button" title="Download as Markdown">Export .md</button>
          <button class="btn btn-primary" id="share" type="button">${doc.role === 'owner' ? 'Share' : 'Access'}</button>
          ${doc.role === 'owner' ? `<button class="icon-btn" id="delete-doc" type="button" title="Delete document" aria-label="Delete document">${icon.trash}</button>` : ''}
        </header>
        <div class="doc-scroll">
          <div class="doc-column">
            <div id="conflict-host"></div>
            <div class="doc-meta-row">
              <span class="avatar-stack">${stack}</span>
              <span class="doc-meta-text" id="doc-meta-text">${esc(ownerLabel)}<span class="sep">·</span>Edited ${esc(timeAgo(doc.updatedAt))}${esc(lastEditorLabel)}<span class="sep">·</span>${collaboratorLabel}</span>
            </div>
            <input class="doc-title" id="title" value="${esc(doc.title)}" maxlength="200" aria-label="Document title" ${doc.canEdit ? '' : 'readonly'} />
            ${doc.canEdit ? '' : `<div class="readonly-banner">${icon.eye} You have view-only access to this document.</div>`}
            <div class="doc-editor" id="doc-editor"><div id="editor"></div></div>
            <footer class="doc-footer">
              <span id="doc-stats">0 words</span>
              <span class="doc-footer-right">v${doc.version ?? 1} · Ctrl/Cmd+S to save</span>
            </footer>
          </div>
        </div>
      </div>`;

    state.quill = new window.Quill('#editor', {
      theme: 'snow',
      readOnly: !doc.canEdit,
      placeholder: doc.canEdit ? 'Start writing…' : '',
      modules: doc.canEdit
        ? {
            toolbar: [
              [{ header: [1, 2, 3, false] }],
              ['bold', 'italic', 'underline', 'strike'],
              [{ list: 'ordered' }, { list: 'bullet' }],
              ['blockquote', 'code-block', 'link'],
              ['clean'],
            ],
          }
        : { toolbar: false },
    });

    try {
      state.quill.setContents(doc.delta || { ops: [{ insert: '\n' }] }, 'silent');
    } catch {
      state.quill.setText('');
      toast('This document could not be rendered; opened blank.', 'error');
    }
    state.dirty = false;
    state.pendingTitle = null;
    updateStats();

    if (doc.canEdit) {
      state.quill.on('text-change', (delta, old, source) => {
        if (source !== 'user') return;
        state.saveEpoch += 1;
        state.dirty = true;
        updateStats();
        scheduleSave();
      });
      const title = app.querySelector('#title');
      title.addEventListener('input', () => {
        state.saveEpoch += 1;
        state.pendingTitle = title.value;
        state.dirty = true;
        if (title.value.trim()) document.title = `${title.value.trim()} — Ajaia Docs`;
        scheduleSave();
      });
      title.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          title.blur();
        }
      });
      title.addEventListener('blur', () => {
        if (!title.value.trim()) {
          title.value = state.doc.title;
          state.pendingTitle = null;
          document.title = `${state.doc.title} — Ajaia Docs`;
          toast('A document needs a title.', 'error');
        }
      });
      if (doc.title === 'Untitled document' && state.quill.getText().trim() === '') {
        title.focus();
        title.select();
      }
    }

    app.querySelector('#back').addEventListener('click', async () => {
      if (state.dirty && state.doc?.canEdit) await flushSave();
      location.hash = '#/';
    });
    app.querySelector('#share').addEventListener('click', openShareModal);
    app.querySelector('#export').addEventListener('click', () => {
      window.location.href = `/api/documents/${doc.id}/export.md`;
    });
    const del = app.querySelector('#delete-doc');
    if (del) {
      del.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Delete document?',
          message: `"${state.doc.title}" will be permanently deleted for you and any collaborators.`,
          confirmLabel: 'Delete',
          danger: true,
        });
        if (!ok) return;
        try {
          await api(`/api/documents/${doc.id}`, { method: 'DELETE' });
          toast('Document deleted');
          state.dirty = false;
          clearTimeout(state.saveTimer);
          state.doc = null;
          location.hash = '#/';
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
  }

  function renderConflictBanner(message) {
    const host = app.querySelector('#conflict-host');
    if (!host) return;
    host.innerHTML = `
      <div class="conflict-banner" role="alert">
        <span class="conflict-icon">${icon.warn}</span>
        <span class="conflict-text">${esc(message)}</span>
        <div class="conflict-actions">
          <button type="button" class="btn" id="conflict-reload">Reload latest</button>
          <button type="button" class="btn btn-primary" id="conflict-overwrite">Overwrite</button>
        </div>
      </div>`;
    host.querySelector('#conflict-reload').addEventListener('click', async () => {
      state.dirty = false;
      state.pendingTitle = null;
      state.conflict = null;
      await openDocument(state.doc.id);
      toast('Loaded latest version');
    });
    host.querySelector('#conflict-overwrite').addEventListener('click', async () => {
      state.conflict = null;
      host.innerHTML = '';
      await flushSave({ force: true });
    });
  }

  function updateEditorMeta() {
    const doc = state.doc;
    if (!doc) return;
    const meta = app.querySelector('#doc-meta-text');
    if (meta) {
      const ownerLabel = doc.role === 'owner' ? 'Owned by you' : `Owned by ${doc.owner?.name || 'someone'}`;
      const lastEditorLabel = doc.updatedBy?.name ? ` by ${doc.updatedBy.name}` : '';
      const collaboratorLabel =
        doc.collaborators.length === 1 ? '1 collaborator' : `${doc.collaborators.length} collaborators`;
      meta.innerHTML = `${esc(ownerLabel)}<span class="sep">·</span>Edited ${esc(timeAgo(doc.updatedAt))}${esc(lastEditorLabel)}<span class="sep">·</span>${collaboratorLabel}`;
    }
    const right = app.querySelector('.doc-footer-right');
    if (right) right.textContent = `v${doc.version ?? 1} · Ctrl/Cmd+S to save`;
  }

  function scheduleSave() {
    setSaveState('saving', 'Saving…');
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => flushSave(), 700);
  }

  async function flushSave({ force = false } = {}) {
    if (!state.dirty || !state.doc || !state.doc.canEdit || state.saving) return;
    clearTimeout(state.saveTimer);
    const doc = state.doc;
    const sentEpoch = state.saveEpoch;
    const sentTitle = state.pendingTitle;
    const payload = {};
    if (sentTitle !== null && sentTitle.trim() && sentTitle.trim() !== doc.title) {
      payload.title = sentTitle.trim();
    }
    if (state.quill) payload.delta = state.quill.getContents();
    if (!Object.keys(payload).length) {
      state.dirty = false;
      setSaveState('saved', 'Saved');
      return;
    }
    if (!force && doc.version !== undefined) payload.version = doc.version;
    state.saving = true;
    try {
      const { document: updated } = await api(`/api/documents/${doc.id}`, { method: 'PATCH', body: payload });
      state.doc = { ...updated };
      state.conflict = null;
      const conflictHost = app.querySelector('#conflict-host');
      if (conflictHost) conflictHost.innerHTML = '';
      if (state.saveEpoch === sentEpoch) {
        state.pendingTitle = null;
        state.dirty = false;
        setSaveState('saved', 'Saved');
      } else {
        setSaveState('saving', 'Saving…');
      }
      document.title = `${updated.title} — Ajaia Docs`;
      updateEditorMeta();
    } catch (err) {
      if (err.status === 409 && err.code === 'version_conflict') {
        state.conflict = err.message;
        setSaveState('error', 'Conflict');
        renderConflictBanner(err.message);
      } else {
        setSaveState('error', 'Not saved');
        toast(err.message, 'error');
      }
    } finally {
      state.saving = false;
    }
    if (state.dirty && !state.conflict) scheduleSave();
  }

  // ----------------------------------------------------------- share modal
  function closeModal() {
    if (state.activeModalEsc) {
      document.removeEventListener('keydown', state.activeModalEsc);
      state.activeModalEsc = null;
    }
    document.querySelector('.modal-backdrop')?.remove();
  }

  function openShareModal() {
    const doc = state.doc;
    if (!doc) return;
    closeModal();
    const isOwner = doc.role === 'owner';
    const collaboratorIds = new Set(doc.collaborators.map((c) => c.user?.id));
    const available = state.users.filter((u) => u.id !== state.me.id && !collaboratorIds.has(u.id));
    const owner = state.users.find((u) => u.id === doc.owner?.id) || doc.owner;

    const people = [
      `<div class="person-row">
        ${avatar(owner, 'avatar-lg')}
        <div class="person-meta">
          <div class="person-name">${esc(owner?.name)}${owner?.id === state.me.id ? '<span class="person-you">you</span>' : ''}</div>
          <div class="person-email">${esc(owner?.email)}</div>
        </div>
        <span class="pill pill-owner">Owner</span>
      </div>`,
      ...doc.collaborators.map(
        (c) => `<div class="person-row">
          ${avatar(c.user, 'avatar-lg')}
          <div class="person-meta">
            <div class="person-name">${esc(c.user?.name)}${c.user?.id === state.me.id ? '<span class="person-you">you</span>' : ''}</div>
            <div class="person-email">${esc(c.user?.email)}</div>
          </div>
          ${
            isOwner
              ? `<select class="person-role" data-role-for="${esc(c.user?.id)}" aria-label="Access level for ${esc(c.user?.name)}">
                   <option value="viewer"${c.role === 'viewer' ? ' selected' : ''}>Can view</option>
                   <option value="editor"${c.role === 'editor' ? ' selected' : ''}>Can edit</option>
                 </select>
                 <button class="icon-btn person-remove" data-remove="${esc(c.user?.id)}" title="Remove access" type="button" aria-label="Remove ${esc(c.user?.name)}">${icon.close}</button>`
              : `<span class="pill ${c.role === 'editor' ? 'pill-editor' : 'pill-viewer'}">${c.role === 'editor' ? 'Can edit' : 'Can view'}</span>`
          }
        </div>`
      ),
    ].join('');

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <div class="modal-head">
          <div>
            <h3 id="share-title">${isOwner ? 'Share document' : 'Who has access'}</h3>
            <p class="modal-sub">${esc(doc.title)}</p>
          </div>
          <button class="icon-btn" id="modal-close" type="button" title="Close" aria-label="Close">${icon.close}</button>
        </div>
        <div class="modal-body">
          <div class="modal-label">People with access</div>
          <div class="people">${people}</div>
          ${
            isOwner
              ? `<div class="share-form">
                   <select class="select" id="share-user" aria-label="Person to share with">
                     ${available.length ? available.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('') : '<option value="">Everyone already has access</option>'}
                   </select>
                   <select class="select role" id="share-role" aria-label="Access level">
                     <option value="viewer">Can view</option>
                     <option value="editor" selected>Can edit</option>
                   </select>
                   <button class="btn btn-primary" id="share-submit" type="button" ${available.length ? '' : 'disabled'}>Share</button>
                 </div>
                 <div class="modal-foot-row">
                   <p class="modal-foot">Viewers can read. Editors can change content. Only the owner can manage access.</p>
                   <button class="btn btn-ghost copy-link-btn" id="copy-link" type="button">${icon.link} Copy link</button>
                 </div>`
              : `<div class="modal-foot-row">
                   <p class="modal-foot">Only the owner can change who has access.</p>
                   <button class="btn btn-ghost copy-link-btn" id="copy-link" type="button">${icon.link} Copy link</button>
                 </div>`
          }
        </div>
      </div>`;
    document.body.appendChild(backdrop);

    const close = () => closeModal();
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) close();
    });
    backdrop.querySelector('#modal-close').addEventListener('click', close);
    const onEsc = (event) => {
      if (event.key === 'Escape') close();
    };
    state.activeModalEsc = onEsc;
    document.addEventListener('keydown', onEsc);

    backdrop.querySelector('#copy-link')?.addEventListener('click', async () => {
      const url = `${location.origin}${location.pathname}#/doc/${doc.id}`;
      try {
        await navigator.clipboard.writeText(url);
        toast('Link copied to clipboard');
      } catch {
        toast('Could not copy link automatically', 'error');
      }
    });

    if (!isOwner) return;

    const refreshEditorAndModal = async (message) => {
      close();
      if (state.dirty && state.doc?.canEdit) await flushSave();
      renderEditor();
      openShareModal();
      if (message) toast(message);
    };

    const submit = backdrop.querySelector('#share-submit');
    submit?.addEventListener('click', async () => {
      const userId = backdrop.querySelector('#share-user').value;
      const role = backdrop.querySelector('#share-role').value;
      if (!userId) return;
      submit.disabled = true;
      try {
        const { document: updated } = await api(`/api/documents/${doc.id}/collaborators`, {
          method: 'POST',
          body: { userId, role },
        });
        state.doc = updated;
        await refreshEditorAndModal('Access granted');
      } catch (err) {
        toast(err.message, 'error');
        submit.disabled = false;
      }
    });

    backdrop.querySelectorAll('[data-role-for]').forEach((select) => {
      select.addEventListener('change', async () => {
        try {
          const { document: updated } = await api(`/api/documents/${doc.id}/collaborators/${select.dataset.roleFor}`, {
            method: 'PATCH',
            body: { role: select.value },
          });
          state.doc = updated;
          toast('Permission updated');
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    backdrop.querySelectorAll('[data-remove]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/documents/${doc.id}/collaborators/${btn.dataset.remove}`, { method: 'DELETE' });
          const removed = state.doc.collaborators.find((c) => c.user?.id === btn.dataset.remove);
          state.doc.collaborators = state.doc.collaborators.filter((c) => c.user?.id !== btn.dataset.remove);
          await refreshEditorAndModal(`Removed ${removed?.user?.name || 'access'}`);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  }

  // -------------------------------------------------------------- routing
  async function loadDocuments() {
    const res = await api('/api/documents');
    state.docs = { owned: res.owned, shared: res.shared };
  }

  async function openDocument(id) {
    try {
      const { document: doc } = await api(`/api/documents/${id}`);
      state.doc = doc;
      renderEditor();
    } catch (err) {
      toast(err.message, 'error');
      location.hash = '#/';
    }
  }

  async function route() {
    if (state.view === 'editor' && state.dirty && state.doc?.canEdit && !state.conflict) {
      await flushSave();
    }
    closeModal();
    const hash = location.hash || '#/';
    const match = hash.match(/^#\/doc\/([\w-]+)$/);
    if (match) {
      if (state.view === 'editor' && state.doc && state.doc.id === match[1]) return;
      await openDocument(match[1]);
      return;
    }
    await loadDocuments();
    renderDashboard();
  }

  async function boot() {
    try {
      const me = await api('/api/me');
      state.me = me.user;
      const users = await api('/api/users');
      state.users = users.users;
    } catch (err) {
      if (err.status === 401) {
        await loadUsersForLogin();
        renderLogin();
        return;
      }
      app.innerHTML = `<div class="login-shell"><div class="login-panel"><div class="login-main"><h1>Could not load Ajaia Docs</h1><p class="lede">${esc(err.message)}</p><button class="btn btn-primary" onclick="location.reload()">Try again</button></div></div></div>`;
      return;
    }
    if (!state.hashListenerBound) {
      state.hashListenerBound = true;
      window.addEventListener('hashchange', () => {
        route().catch((err) => toast(err.message, 'error'));
      });
    }
    await route();
  }

  window.addEventListener('beforeunload', (event) => {
    if (state.dirty && state.doc?.canEdit) {
      flushSave();
      event.preventDefault();
      event.returnValue = '';
    }
  });

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's' && state.view === 'editor') {
      event.preventDefault();
      if (state.dirty) flushSave();
      else if (state.doc?.canEdit) toast('All changes already saved', 'info', 1800);
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && state.view === 'dashboard') {
      event.preventDefault();
      const search = app.querySelector('#search');
      if (search) {
        search.focus();
        search.select();
      }
    }
  });

  boot();
})();
