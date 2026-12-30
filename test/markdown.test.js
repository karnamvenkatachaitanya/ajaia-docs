import { test } from 'node:test';
import assert from 'node:assert/strict';

import { markdownToDelta, deltaToMarkdown, plainTextToDelta, deltaToText } from '../src/markdown.js';

test('markdown headings, lists and inline marks become quill attributes', () => {
  const delta = markdownToDelta('# Title\n\n**bold** and *italic*\n\n- one\n- two\n\n1. first\n');
  const ops = delta.ops;

  assert.deepEqual(ops.slice(0, 2), [
    { insert: 'Title' },
    { insert: '\n', attributes: { header: 1 } },
  ]);
  assert.ok(ops.some((op) => op.insert === 'bold' && op.attributes.bold));
  assert.ok(ops.some((op) => op.insert === 'italic' && op.attributes.italic));
  assert.equal(ops.filter((op) => op.attributes?.list === 'bullet').length, 2);
  assert.equal(ops.filter((op) => op.attributes?.list === 'ordered').length, 1);
  assert.equal(ops[ops.length - 1].insert, '\n');
});

test('code fences become code blocks and are not parsed as markdown', () => {
  const delta = markdownToDelta('```\n# not a heading\n**not bold**\n```\n');
  assert.ok(delta.ops.some((op) => op.insert === '# not a heading' && !op.attributes));
  assert.equal(delta.ops.filter((op) => op.attributes?.['code-block']).length, 2);
});

test('plain text keeps every line and blank line', () => {
  const delta = plainTextToDelta('first line\n\nsecond line');
  const text = delta.ops.map((op) => op.insert).join('');
  assert.equal(text, 'first line\n\nsecond line\n');
});

test('exporting to markdown round-trips a document', () => {
  const source = '# Title\n\nSome **bold** text.\n\n- one\n- two\n';
  const markdown = deltaToMarkdown(markdownToDelta(source));
  assert.equal(markdown, source);
});

test('card previews flatten a delta to one line', () => {
  const preview = deltaToText(markdownToDelta('# Hello\n\nworld\n'), 40);
  assert.equal(preview, 'Hello · world');
});
