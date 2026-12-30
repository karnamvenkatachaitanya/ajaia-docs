/**
 * Markdown / plain-text import and Markdown export.
 *
 * Documents are stored as Quill deltas so formatting round-trips exactly. Import
 * therefore needs a small markdown -> delta conversion, which is also the part of
 * this app most worth unit testing.
 */

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const ORDERED = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const FENCE = /^\s*```/;

/** Split a line into inline-formatted ops (bold, italic, code, links). */
export function parseInline(text) {
  const ops = [];
  const re = /(\*\*([^*]+)\*\*)|(__([^_]+)__)|(\*([^*]+)\*)|(_([^_]+)_)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) ops.push({ insert: text.slice(last, m.index) });
    if (m[2] !== undefined) ops.push({ insert: m[2], attributes: { bold: true } });
    else if (m[4] !== undefined) ops.push({ insert: m[4], attributes: { bold: true } });
    else if (m[6] !== undefined) ops.push({ insert: m[6], attributes: { italic: true } });
    else if (m[8] !== undefined) ops.push({ insert: m[8], attributes: { italic: true } });
    else if (m[10] !== undefined) ops.push({ insert: m[10], attributes: { code: true } });
    else if (m[12] !== undefined) ops.push({ insert: m[12], attributes: { link: m[13] } });
    last = re.lastIndex;
  }
  if (last < text.length) ops.push({ insert: text.slice(last) });
  return ops;
}

/** Convert markdown source into a Quill delta. */
export function markdownToDelta(markdown) {
  const text = String(markdown ?? '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const ops = [];
  let inFence = false;

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');

    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      ops.push({ insert: line });
      ops.push({ insert: '\n', attributes: { 'code-block': true } });
      continue;
    }
    if (!line.trim()) {
      // a blank line separates blocks; the editor does not need an empty paragraph for it
      continue;
    }

    let m = HEADING.exec(line);
    if (m) {
      const level = Math.min(m[1].length, 6);
      ops.push(...parseInline(m[2].trim()));
      ops.push({ insert: '\n', attributes: { header: level } });
      continue;
    }
    m = BULLET.exec(line);
    if (m) {
      ops.push(...parseInline(m[1].trim()));
      ops.push({ insert: '\n', attributes: { list: 'bullet' } });
      continue;
    }
    m = ORDERED.exec(line);
    if (m) {
      ops.push(...parseInline(m[1].trim()));
      ops.push({ insert: '\n', attributes: { list: 'ordered' } });
      continue;
    }
    m = QUOTE.exec(line);
    if (m) {
      ops.push(...parseInline(m[1].trim()));
      ops.push({ insert: '\n', attributes: { blockquote: true } });
      continue;
    }
    // horizontal rules are not modelled in the editor; keep the text so nothing is lost
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      ops.push({ insert: '\n' });
      continue;
    }
    ops.push(...parseInline(line));
    ops.push({ insert: '\n' });
  }

  if (!ops.length) ops.push({ insert: '\n' });
  // Quill always terminates a document with a newline
  const lastOp = ops[ops.length - 1];
  if (typeof lastOp.insert === 'string' && !lastOp.insert.endsWith('\n')) ops.push({ insert: '\n' });
  return { ops };
}

/** Convert plain text into a delta, one paragraph per line. */
export function plainTextToDelta(text) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const ops = lines.map((line) => ({ insert: line }));
  const out = [];
  for (const op of ops) {
    out.push({ insert: op.insert });
    out.push({ insert: '\n' });
  }
  if (!out.length) out.push({ insert: '\n' });
  return { ops: out };
}

function markInline(text, attrs) {
  if (!text) return text;
  let out = text;
  if (attrs.code) out = `\`${out}\``;
  if (attrs.italic) out = `*${out}*`;
  if (attrs.bold) out = `**${out}**`;
  if (attrs.link) out = `[${out}](${attrs.link})`;
  return out;
}

function renderLine(text, attrs) {
  const header = attrs.header;
  if (header) return `${'#'.repeat(Math.min(header, 6))} ${text}`;
  if (attrs.list === 'ordered') return `1. ${text}`;
  if (attrs.list === 'bullet') return `- ${text}`;
  if (attrs.blockquote) return `> ${text}`;
  if (attrs['code-block']) return `    ${text}`;
  return text;
}

function blockKind(attrs) {
  if (attrs.header) return `heading-${attrs.header}`;
  if (attrs.list) return `list-${attrs.list}`;
  if (attrs.blockquote) return 'quote';
  if (attrs['code-block']) return 'code';
  return 'paragraph';
}

/** Convert a Quill delta back into markdown (used by the .md export). */
export function deltaToMarkdown(delta) {
  const ops = Array.isArray(delta?.ops) ? delta.ops : [];
  const blocks = [];
  let current = '';

  for (const op of ops) {
    if (typeof op.insert !== 'string') continue; // embeds are not exported
    const attrs = op.attributes || {};
    const parts = op.insert.split('\n');
    for (let i = 0; i < parts.length; i += 1) {
      if (i > 0) {
        blocks.push({ text: renderLine(current, attrs), kind: blockKind(attrs) });
        current = '';
      }
      if (parts[i]) current += markInline(parts[i], attrs);
    }
  }
  if (current) blocks.push({ text: current, kind: 'paragraph' });

  // Blank lines between different block kinds keep the markdown valid: without
  // them a list directly under a paragraph line is read as lazy continuation.
  const lines = [];
  let previous = null;
  for (const block of blocks) {
    const empty = block.text.trim() === '';
    if (empty && previous === null) continue;
    if (previous !== null && (block.kind !== previous || block.kind.startsWith('heading'))) lines.push('');
    if (empty) {
      if (lines[lines.length - 1] === '') continue;
      lines.push('');
    } else {
      lines.push(block.text);
    }
    previous = block.kind;
  }

  return `${lines.join('\n').replace(/\n+$/, '')}\n`;
}

/** Plain-text preview of a delta, for document cards. */
export function deltaToText(delta, limit = 160) {
  const ops = Array.isArray(delta?.ops) ? delta.ops : [];
  const text = ops
    .map((op) => (typeof op.insert === 'string' ? op.insert : ' '))
    .join('')
    .replace(/\s*\n\s*/g, ' \u00b7 ')
    .replace(/\s+/g, ' ')
    .replace(/^(?:\s*\u00b7\s*)+|(?:\s*\u00b7\s*)+$/g, '')
    .trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}
