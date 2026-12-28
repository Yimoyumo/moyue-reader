// Smoke test for the packaged Linux build (dist/moyue-reader/moyue-reader).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAUNCHER = process.env.MOYUE_LAUNCHER || path.join(ROOT, 'dist', 'moyue-reader', 'moyue-reader');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moyue-packaged-'));
const userFile = process.argv[2];
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

assert.ok(fs.existsSync(LAUNCHER), 'run "npm run build:linux" first');
const app = await electron.launch({
  executablePath: LAUNCHER,
  args: [],
  cwd: ROOT,
  env: { ...process.env, MOYUE_DATA_DIR: dataDir },
  timeout: 45000,
});
const page = await app.firstWindow({ timeout: 30000 });
page.setDefaultTimeout(10000);
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
await page.waitForFunction(() => document.body && !document.body.classList.contains('booting'), null, { timeout: 20000 });
await page.waitForTimeout(400);

const info = await app.evaluate(({ app: a }) => ({ isPackaged: a.isPackaged, appPath: a.getAppPath(), version: a.getVersion(), name: a.getName() }));
console.log('packaged info:', info);
assert.equal(info.isPackaged, true);
assert.ok(info.appPath.endsWith('app.asar'));
assert.equal(info.version, PKG.version);
assert.equal(await page.locator('.book-card').count(), 1);
assert.equal(await page.locator('.book-title').first().textContent(), '云边书店');

if (userFile) {
  await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, userFile);
  await page.click('.shelf-actions [data-action="import"]');
  await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 2, null, { timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 6000 });
  const imported = await page.evaluate((name) => window.api.libraryLoad()
    .then((lib) => lib.books.find((b) => b.fileName === name)), path.basename(userFile));
  assert.ok(imported, 'the dropped file should be recorded in the library');
  assert.ok(imported.chapterCount >= 1);
  assert.ok(imported.charCount > 0);
  assert.equal(await page.locator('.book-card').first().locator('.book-title').textContent(), imported.title);
}

// Open the first card, flip a page with the wheel, then search.
await page.locator('.book-card').first().locator('.cover-btn').click();
await page.waitForFunction(() => document.querySelector('#readerView').classList.contains('active') && document.querySelector('.chapter-content'), null, { timeout: 30000 });
await page.waitForTimeout(500);
const before = await page.evaluate(() => ({ ch: document.querySelector('.chapter-title')?.textContent, status: document.querySelector('#pageStatus').textContent }));
const box = await page.locator('#pageViewport').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.wheel(0, 120);
await page.waitForTimeout(550);
const after = await page.evaluate(() => ({ ch: document.querySelector('.chapter-title')?.textContent, status: document.querySelector('#pageStatus').textContent }));
console.log('reader:', before, '->', after);
assert.match(after.status, /^\d+ \/ \d+$/);
await page.keyboard.press('Control+f');
await page.waitForFunction(() => document.activeElement === document.querySelector('#searchInput'));
await page.keyboard.type(userFile ? '的' : '灯塔');
await page.waitForFunction(() => document.querySelectorAll('.search-result').length > 0, null, { timeout: 15000 });
assert.match(await page.locator('#searchMeta').textContent(), /共找到 \d/);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await page.click('#btnBackShelf');
await page.waitForFunction(() => document.body.classList.contains('mode-shelf'));
assert.deepEqual(errors, []);
console.log('packaged smoke: OK');
await app.close();
fs.rmSync(dataDir, { recursive: true, force: true });
