/* Capture product screenshots with a real Chrome against a locally running server.
 * Usage: BASE_URL=http://127.0.0.1:3000 node scripts/shoot.mjs
 *        OUT_DIR=/tmp/shots BASE_URL=... node scripts/shoot.mjs   # capture elsewhere
 */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const OUT = path.resolve(process.env.OUT_DIR || 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

fs.writeFileSync(
  '/tmp/launch-checklist.md',
  `# Launch checklist

Draft plan for the **editor beta** rollout.

## Before launch
- Freeze the schema on Friday
- Run the *access audit* with two design partners
- Confirm the share flow with a viewer account

## Launch day
1. Flip the feature flag to 10% of workspaces
2. Watch error rates for two hours
3. Publish the changelog note
`
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 2 },
});

const page = await browser.newPage();
const errors = [];
page.on('pageerror', (err) => errors.push(String(err)));

async function shot(name) {
  await sleep(320);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log('shot', name);
}

async function signIn(userId) {
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
  await page.waitForSelector(`.account[data-user="${userId}"]`, { timeout: 15000 });
  await page.click(`.account[data-user="${userId}"]`);
  await page.click('#login-submit');
  await page.waitForSelector('.doc-row, .empty-state', { timeout: 15000 });
  await sleep(400);
}

async function signOut() {
  if (!(await page.$('#sign-out'))) {
    await page.goto(`${BASE}/#/`, { waitUntil: 'networkidle0' });
  }
  await page.waitForSelector('#sign-out');
  await page.click('#sign-out');
  await page.waitForSelector('.account');
}

// 1. sign in
await page.goto(`${BASE}/`, { waitUntil: 'networkidle0' });
await page.waitForSelector('.account');
await page.click('.account[data-user="u_alice"]');
await shot('01-sign-in');

// 2. dashboard as the owner
await page.click('#login-submit');
await page.waitForSelector('.doc-row');
await sleep(600);
await shot('02-document-list');

// 3. editor
await page.click('.doc-row[data-doc="d_roadmap"]');
await page.waitForSelector('.ql-editor p');
await sleep(500);
await shot('03-editor');

// 4. share dialog
await page.click('#share');
await page.waitForSelector('.modal');
await shot('04-sharing');
await page.click('#modal-close');

// 5. type, autosave, reload: persistence across a refresh
await page.click('.ql-editor p:last-of-type');
await page.keyboard.press('End');
await page.keyboard.type(' Typed in the browser, then reloaded.');
await page.waitForFunction(() => document.querySelector('#save-state')?.textContent.includes('Saving'), { timeout: 5000 });
await page.waitForFunction(() => document.querySelector('#save-state')?.textContent.trim() === 'Saved', { timeout: 10000 });
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('.ql-editor p');
const persisted = await page.evaluate(() => document.body.innerText.includes('Typed in the browser, then reloaded.'));
if (!persisted) throw new Error('typed text did not survive a reload');
await shot('05-persisted-after-reload');

// 6. import a markdown file into a new document
await page.click('#back');
await page.waitForSelector('#file-input');
const input = await page.$('#file-input');
await input.uploadFile('/tmp/launch-checklist.md');
await page.waitForFunction(() => /launch checklist/i.test(document.querySelector('#title')?.value || ''), { timeout: 15000 });
await sleep(900);
await shot('06-imported-document');

// 7. the other side of sharing: Bob sees it under "Shared with me"
await page.click('#back');
await signOut();
await signIn('u_bob');
await shot('07-shared-with-me');

// 8. view-only access: Alice is only a viewer on Bob's design review doc
await signOut();
await signIn('u_alice');
await page.click('.doc-row[data-doc="d_design_review"]');
await page.waitForSelector('.readonly-banner', { timeout: 15000 });
await sleep(500);
await shot('08-view-only');

// 9. empty state: Carol has no documents
await signOut();
await signIn('u_carol');
await page.waitForSelector('.empty-state');
await shot('09-empty-state');

console.log('page errors:', JSON.stringify(errors));
await browser.close();
