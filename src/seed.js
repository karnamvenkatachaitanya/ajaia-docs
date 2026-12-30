import { hashPassword } from './auth.js';

export const DEMO_PASSWORD = 'demo1234';

/** Build a Quill delta from a compact spec: {h1:'text'}, {p:'text'}, {b:'text'}, {li:'text'}, {ol:'text'} */
function delta(blocks) {
  const ops = [];
  for (const block of blocks) {
    const [kind, text] = Object.entries(block)[0];
    const attrs = { h1: { header: 1 }, h2: { header: 2 }, b: { list: 'bullet' }, ol: { list: 'ordered' } }[kind] || {};
    if (typeof text === 'string') {
      ops.push({ insert: text });
      ops.push({ insert: '\n', attributes: attrs });
    } else {
      // array of {text, attributes} segments followed by a newline with the block attributes
      for (const seg of text) ops.push(seg.attributes ? { insert: seg.text, attributes: seg.attributes } : { insert: seg.text });
      ops.push({ insert: '\n', attributes: attrs });
    }
  }
  return { ops };
}

const now = Date.now();
const hoursAgo = (h) => new Date(now - h * 3600 * 1000).toISOString();

export function seedData() {
  const users = [
    { id: 'u_alice', name: 'Alice Chen', email: 'alice@ajaia.dev', color: '#4f46e5', passwordHash: hashPassword(DEMO_PASSWORD) },
    { id: 'u_bob', name: 'Bob Martinez', email: 'bob@ajaia.dev', color: '#0d9488', passwordHash: hashPassword(DEMO_PASSWORD) },
    { id: 'u_carol', name: 'Carol Nair', email: 'carol@ajaia.dev', color: '#b45309', passwordHash: hashPassword(DEMO_PASSWORD) },
  ];

  const documents = [
    {
      id: 'd_roadmap',
      title: 'Q1 Product Roadmap',
      ownerId: 'u_alice',
      createdAt: hoursAgo(52),
      updatedAt: hoursAgo(3),
      updatedBy: 'u_alice',
      delta: delta([
        { p: [{ text: 'Owner: ' }, { text: 'Alice Chen', attributes: { bold: true } }, { text: ' · Last reviewed 12 January' }] },
        { h2: 'Themes' },
        { b: 'Ship the editor beta to five design partners' },
        { b: 'Cut document open time below 400ms on a cold cache' },
        { b: 'Make sharing legible: owners should always see who has access' },
        { h2: 'Milestones' },
        { ol: 'Editor beta — week 3' },
        { ol: 'Sharing audit log — week 6' },
        { ol: 'Public launch — week 11' },
        { p: [{ text: 'Open question: ', attributes: { italic: true } }, { text: 'do we hold the launch for offline mode, or ship without it and follow up in Q2?' }] },
      ]),
      collaborators: [
        { userId: 'u_bob', role: 'editor', addedAt: hoursAgo(40), addedBy: 'u_alice' },
      ],
    },
    {
      id: 'd_design_review',
      title: 'Design review — document list',
      ownerId: 'u_bob',
      createdAt: hoursAgo(30),
      updatedAt: hoursAgo(9),
      updatedBy: 'u_bob',
      delta: delta([
        { p: 'Attendees: Bob, Alice, Carol' },
        { h2: 'What we looked at' },
        { b: 'Empty state for a brand new account' },
        { b: 'How shared documents are labelled when the owner is also a teammate' },
        { b: 'Row density on a 13-inch screen' },
        { h2: 'Decisions' },
        { ol: 'Owned and shared stay in separate sections until we have real usage data' },
        { ol: 'Role badges are always visible, not on hover' },
        { p: [{ text: 'Follow-up: ', attributes: { bold: true } }, { text: 'Bob to prototype the shared-with-me empty state.' }] },
      ]),
      collaborators: [
        { userId: 'u_alice', role: 'viewer', addedAt: hoursAgo(28), addedBy: 'u_bob' },
      ],
    },
    {
      id: 'd_welcome',
      title: 'Welcome to Ajaia Docs',
      ownerId: 'u_alice',
      createdAt: hoursAgo(60),
      updatedAt: hoursAgo(48),
      updatedBy: 'u_alice',
      delta: delta([
        { p: 'A small, focused document editor. Everything here is stored server-side, so a refresh never loses your work.' },
        { h2: 'Things worth trying' },
        { b: 'Format text with the toolbar — bold, italic, underline, headings, lists' },
        { b: 'Import a .txt or .md file from the document list to turn it into a new draft' },
        { b: 'Open Share on a document you own and grant a teammate view or edit access' },
        { b: 'Sign in as Bob to see the other side of a shared document' },
        { p: [{ text: 'Demo password for every seeded account: ', attributes: { italic: true } }, { text: 'demo1234', attributes: { code: true } }] },
      ]),
      collaborators: [],
    },
  ];

  return { version: 1, users, documents };
}
