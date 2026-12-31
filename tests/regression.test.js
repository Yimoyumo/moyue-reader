/**
 * Generic real-book regression runner.
 *
 * Usage:
 *   node tests/regression.test.js "/path/to/novel.txt"
 *
 * The TXT file is imported as a copy through the normal UI flow; the original
 * file is never modified. Expected metadata comes from the parser, while every
 * assertion below is exercised through the real Electron interface.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';
import electronPath from 'electron';
import { decodeBook, encodingLabel } from '../src/renderer/js/encoding.js';
import { parseNovel } from '../src/renderer/js/parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SOURCE_FILE = path.resolve(process.argv[2] || process.env.MOYUE_REGRESSION_TXT || '');
if (!process.argv[2] && !process.env.MOYUE_REGRESSION_TXT) {
  console.error('Usage: node tests/regression.test.js "/path/to/novel.txt"');
  process.exit(2);
}
if (!fs.existsSync(SOURCE_FILE)) {
  console.error(`File not found: ${SOURCE_FILE}`);
  process.exit(2);
}
const SOURCE_SIZE = fs.statSync(SOURCE_FILE).size;
const SOURCE_NAME = path.basename(SOURCE_FILE);

// ---- Expectations derived from the book itself -----------------------------
const rawBytes = new Uint8Array(fs.readFileSync(SOURCE_FILE));
const decoded = decodeBook(rawBytes, 'auto');
const expected = {
  encoding: decoded.encoding,
  ...parseNovel(decoded.text, SOURCE_NAME),
};
if (!expected.totalChars || !expected.chapters.length) {
  console.error('This file contains no readable text.');
  process.exit(2);
}
const CHAPTERS = expected.chapters;
const BIG_POOL = CHAPTERS.length > 2 ? CHAPTERS.slice(1) : CHAPTERS;
const BIG = BIG_POOL.reduce((a, b) => (b.charCount > a.charCount ? b : a));
const JUMP = CHAPTERS.length > 1 ? CHAPTERS[CHAPTERS.length - 2] : CHAPTERS[0];
const WRONG_ENCODING = expected.encoding === 'gb18030' ? 'big5' : 'gb18030';

function findUniquePhrase(novel, chapter) {
  const plains = novel.chapters.map((c) => c.plain);
  const count = (q) => plains.reduce((sum, p) => {
    let n = 0;
    let i = 0;
    while ((i = p.indexOf(q, i)) !== -1) { n += 1; i += q.length; }
    return sum + n;
  }, 0);
  for (const para of chapter.paragraphs) {
    const chunks = para.match(/[\u4e00-\u9fffA-Za-z0-9]{6,}/g) || [];
    for (const chunk of chunks) {
      const len = Math.min(10, chunk.length);
      for (let s = 0; s + len <= chunk.length; s += 3) {
        const q = chunk.slice(s, s + len);
        if (count(q) === 1) return q;
      }
    }
  }
  return null;
}
const UNIQUE_QUERY = findUniquePhrase(expected, BIG);

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'moyue-regression-'));
let passed = 0;
let failed = 0;
const failures = [];
const launched = new Set();

async function closeApps() {
  for (const a of Array.from(launched)) {
    try { await a.close(); } catch (_) { /* ignore */ }
    launched.delete(a);
  }
}

async function step(name, fn) {
  const started = Date.now();
  try {
    await fn();
    passed += 1;
    console.log(`  \x1b[32m✓\x1b[0m ${name} \x1b[2m(${Date.now() - started}ms)\x1b[0m`);
  } catch (err) {
    failed += 1;
    failures.push({ name, err });
    console.error(`  \x1b[31m✗ ${name}\x1b[0m\n    ${String(err.stack || err.message).split('\n').slice(0, 6).join('\n    ')}`);
  }
}

const IS_LINUX = process.platform === 'linux';

async function launch(dataDir) {
  await closeApps();
  const env = { ...process.env, MOYUE_DATA_DIR: dataDir };
  if (IS_LINUX) env.ELECTRON_DISABLE_SANDBOX = '1';
  const app = await electron.launch({
    executablePath: electronPath,
    args: IS_LINUX ? ['.', '--no-sandbox'] : ['.'],
    cwd: ROOT,
    env,
    timeout: 45000,
  });
  launched.add(app);
  app.on('close', () => launched.delete(app));
  const page = await app.firstWindow({ timeout: 30000 });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await page.waitForFunction(() => document.body && !document.body.classList.contains('booting'), null, { timeout: 20000 });
  await page.waitForTimeout(250);
  return { app, page, errors };
}

async function stubDialog(app, paths) {
  await app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths });
  }, paths);
}

async function waitReaderReady(page) {
  await page.waitForFunction(() => {
    const v = document.querySelector('#readerView');
    if (!v.classList.contains('active')) return false;
    if (!document.querySelector('#readerLoading').classList.contains('hidden')) return false;
    return Boolean(v.querySelector('.chapter-content'));
  }, null, { timeout: 30000 });
  await page.waitForTimeout(180);
}

async function waitShelf(page) {
  await page.waitForFunction(() => document.body.classList.contains('mode-shelf'), null, { timeout: 10000 });
  await page.waitForTimeout(200);
}

async function openSearchByShortcut(page) {
  await page.keyboard.press('Control+f');
  await page.waitForFunction(() => !document.querySelector('#searchModal').classList.contains('hidden')
    && document.activeElement === document.querySelector('#searchInput'), null, { timeout: 4000 });
}

async function openCardMenu(page, card) {
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  await page.waitForTimeout(480);
  await card.locator('.card-menu-btn').click();
  await page.waitForSelector('.popover-menu', { state: 'visible', timeout: 4000 });
  await page.waitForTimeout(100);
}

async function state(page) {
  return page.evaluate(() => {
    const v = document.querySelector('#readerView');
    return {
      view: document.body.classList.contains('mode-reader') ? 'reader' : 'shelf',
      mode: v.dataset.mode,
      chapter: v.querySelector('.chapter-title')?.textContent || '',
      status: document.querySelector('#pageStatus').textContent,
      scrollStatus: document.querySelector('#scrollStatus').textContent,
      meta: document.querySelector('#rtBookMeta').textContent,
      marks: v.querySelectorAll('mark.hit').length,
      currentMarks: v.querySelectorAll('mark.current').length,
      theme: document.body.dataset.theme,
      badge: document.querySelector('#encodingBadge').textContent,
      select: document.querySelector('#encodingSelect').value,
      scrollTop: document.querySelector('#scrollViewport').scrollTop,
    };
  });
}

const wait = (page, ms) => page.waitForTimeout(ms);
const recordByFileName = async (page) => {
  const lib = await page.evaluate(() => window.api.libraryLoad());
  return { lib, rec: lib.books.find((b) => b.fileName === SOURCE_NAME) };
};

// ===========================================================================
console.log('\n真实小说回归测试');
console.log(`文件: ${SOURCE_FILE}`);
console.log(`大小: ${(SOURCE_SIZE / 1024 / 1024).toFixed(2)} MB`);
console.log(`解析: 《${expected.title}》 ${expected.author} · ${CHAPTERS.length} 章 · ${expected.totalChars.toLocaleString()} 字 · ${encodingLabel(expected.encoding)}`);
console.log(`长章: ${BIG.title}（${BIG.charCount.toLocaleString()} 字）\n`);

let app;
let page;
let errors;
let beforeRestart = null;

await step('导入：书名、作者、章节、编码与副本大小正确', async () => {
  ({ app, page, errors } = await launch(DATA_DIR));
  await stubDialog(app, [SOURCE_FILE]);
  const t0 = Date.now();
  await page.click('.shelf-actions [data-action="import"]');
  await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 2, null, { timeout: 30000 });
  const importMs = Date.now() - t0;
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 6000 });
  assert.equal(await page.locator('.book-card').first().locator('.book-title').textContent(), expected.title);
  assert.equal(await page.locator('.book-card').first().locator('.book-author').textContent(), expected.author);
  assert.match(await page.locator('#shelfStats').textContent(), /共 2 本藏书/);
  const { rec } = await recordByFileName(page);
  assert.ok(rec, 'imported record should exist');
  assert.equal(rec.author, expected.author);
  assert.equal(rec.chapterCount, CHAPTERS.length);
  assert.equal(rec.charCount, expected.totalChars);
  assert.equal(rec.encoding, expected.encoding);
  assert.equal(rec.encodingAuto, true);
  assert.equal(rec.size, SOURCE_SIZE);
  const stored = path.join(DATA_DIR, 'library', 'books', rec.storedFile);
  assert.equal(fs.statSync(stored).size, SOURCE_SIZE);
  assert.equal(fs.existsSync(SOURCE_FILE), true);
  console.log(`    → 导入耗时 ${importMs}ms`);
});

await step('打开：首章内容与解析一致，简介/正文排版干净', async () => {
  await page.locator('.book-card').first().locator('.cover-btn').click();
  await waitReaderReady(page);
  const st = await state(page);
  assert.equal(st.chapter, CHAPTERS[0].title);
  assert.match(st.status, /^1 \/ \d+$/);
  assert.ok(st.meta.startsWith(`第 1 / ${CHAPTERS.length} 章`), st.meta);
  const firstPara = await page.locator('.chapter-content p').first().textContent();
  assert.equal(firstPara, CHAPTERS[0].paragraphs[0]);
});

await step('翻页：鼠标滚轮上下滚动可翻页并同步元信息', async () => {
  const before = await state(page);
  const pages = Number(before.status.split('/')[1].trim());
  const box = await page.locator('#pageViewport').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 120);
  await wait(page, 540);
  const after = await state(page);
  if (pages >= 2) {
    assert.equal(after.chapter, before.chapter);
    assert.equal(after.status, `2 / ${pages}`);
    await wait(page, 200);
    await page.mouse.wheel(0, -120);
    await wait(page, 540);
    assert.equal((await state(page)).status, before.status);
  } else {
    assert.notEqual(`${after.chapter}|${after.status}`, `${before.chapter}|${before.status}`);
    await wait(page, 200);
    await page.mouse.wheel(0, -120);
    await wait(page, 540);
    const back = await state(page);
    assert.equal(back.chapter, before.chapter);
    assert.equal(back.status, before.status);
  }
});

await step('目录：分批加载、筛选并打开最长章节', async () => {
  await page.click('#btnOpenToc');
  await wait(page, 440);
  assert.equal(await page.locator('#tocCount').textContent(), String(CHAPTERS.length));
  const firstBatch = Math.min(300, CHAPTERS.length);
  assert.equal(await page.locator('.toc-item').count(), firstBatch);
  assert.equal(await page.locator('.toc-load-more').count(), CHAPTERS.length > 300 ? 1 : 0);
  if (CHAPTERS.length > 300) {
    await page.locator('.toc-load-more').click();
    await wait(page, 240);
    assert.equal(await page.locator('.toc-item').count(), Math.min(600, CHAPTERS.length));
  }
  await page.fill('#tocFilter', BIG.title);
  await wait(page, 240);
  assert.ok(await page.locator('.toc-item').count() >= 1);
  const t0 = Date.now();
  await page.locator('.toc-item').first().click();
  await page.waitForFunction((t) => document.querySelector('.chapter-title')?.textContent === t, BIG.title, { timeout: 10000 });
  await wait(page, 460);
  const openMs = Date.now() - t0;
  const st = await state(page);
  const bigPages = Number(st.status.split('/')[1].trim());
  assert.equal(st.status, `1 / ${bigPages}`);
  assert.ok(st.meta.startsWith(`第 ${BIG.index + 1} / ${CHAPTERS.length} 章`), st.meta);
  assert.equal(await page.locator('.chapter-content p').count(), BIG.paragraphs.length);
  // reopening starts with a clean filter and the active chapter highlighted
  await page.click('#btnOpenToc');
  await wait(page, 440);
  assert.equal(await page.locator('#tocFilter').inputValue(), '');
  assert.equal(await page.locator('.toc-item.active .toc-name').textContent(), BIG.title);
  await page.keyboard.press('Escape');
  await wait(page, 260);
  console.log(`    → ${BIG.title}：${BIG.paragraphs.length} 段 / ${bigPages} 页，打开耗时 ${openMs}ms`);
});

await step('翻页：方向键翻页', async () => {
  const before = await state(page);
  const pages = Number(before.status.split('/')[1].trim());
  const steps = Math.min(4, pages - 1);
  for (let i = 0; i < steps; i += 1) {
    await page.keyboard.press('ArrowRight');
    await wait(page, 160);
  }
  await wait(page, 420);
  assert.equal((await state(page)).status, `${1 + steps} / ${pages}`);
});

await step('搜索：定位到长章节命中并高亮，高频词封顶提示', async () => {
  const before = await state(page);
  await openSearchByShortcut(page);
  if (UNIQUE_QUERY) {
    await page.keyboard.type(UNIQUE_QUERY);
    await page.waitForFunction(() => document.querySelector('#searchMeta').textContent === '共找到 1 处匹配', null, { timeout: 20000 });
    assert.equal(await page.locator('.search-result').count(), 1);
    assert.ok((await page.locator('.sr-snippet').textContent()).includes(UNIQUE_QUERY));
    await page.keyboard.press('Enter');
    await wait(page, 680);
    const st = await state(page);
    assert.equal(st.currentMarks, 1);
    assert.equal(st.chapter, BIG.title);
    const visible = await page.evaluate(() => {
      const m = document.querySelector('mark.current');
      if (!m) return false;
      const r = m.getBoundingClientRect();
      const vp = document.querySelector('#pageViewport').getBoundingClientRect();
      return r.left >= vp.left - 2 && r.right <= vp.right + 2 && r.top >= vp.top - 2 && r.bottom <= vp.bottom + 2;
    });
    assert.equal(visible, true, 'the search hit should be on the visible page');
    console.log(`    → 唯一命中「${UNIQUE_QUERY}」：${before.status} → ${st.status}`);
  } else {
    // Fallback for extremely repetitive books without a unique phrase
    await page.keyboard.type('的');
    await page.waitForFunction(() => document.querySelectorAll('.search-result').length > 0, null, { timeout: 20000 });
    await page.keyboard.press('Enter');
    await wait(page, 680);
    assert.equal((await state(page)).currentMarks, 1);
  }
  // common character → capped result list
  await openSearchByShortcut(page);
  await page.fill('#searchInput', '的');
  await page.waitForFunction(() => {
    const t = document.querySelector('#searchMeta').textContent;
    return t.includes('共找到');
  }, null, { timeout: 20000 });
  await wait(page, 250);
  const meta = await page.locator('#searchMeta').textContent();
  const count = await page.locator('.search-result').count();
  assert.ok(count >= 1);
  if (meta.includes('999+')) {
    assert.equal(count, 120);
    assert.match(meta, /共找到 999\+ 处匹配，显示前 120 处/);
  }
  await page.keyboard.press('Escape');
  await wait(page, 260);
  assert.equal(await page.locator('#searchModal').evaluate((el) => el.classList.contains('hidden')), true);
});

await step('书签：添加、列表核对、点击跳回', async () => {
  const marked = await state(page);
  await page.keyboard.press('Control+b');
  await wait(page, 280);
  assert.equal(await page.locator('#bmLabel').textContent(), '已加书签');
  assert.equal(await page.locator('#bmCount').textContent(), '1');
  await page.click('#btnOpenToc');
  await wait(page, 440);
  await page.click('#tabBookmarks');
  await wait(page, 240);
  assert.equal(await page.locator('.bm-item').count(), 1);
  assert.ok((await page.locator('.bm-chapter').textContent()).includes(BIG.title));
  assert.ok((await page.locator('.bm-excerpt').textContent()).trim().length > 5);
  await page.locator('.bm-item').first().click();
  await wait(page, 540);
  const back = await state(page);
  assert.equal(back.chapter, marked.chapter);
  assert.equal(back.status, marked.status);
});

await step('编码：切换到错误编码再切回自动，章节与页码原样恢复', async () => {
  const before = await state(page);
  await page.click('#btnOpenSettings');
  await wait(page, 350);
  await page.selectOption('#encodingSelect', WRONG_ENCODING);
  await page.waitForFunction((label) => document.querySelector('#readerLoading').classList.contains('hidden')
    && document.querySelector('#encodingBadge').textContent === label, encodingLabel(WRONG_ENCODING), { timeout: 20000 });
  await wait(page, 240);
  const wrong = await state(page);
  assert.equal(wrong.select, WRONG_ENCODING);
  assert.equal(wrong.badge, encodingLabel(WRONG_ENCODING));
  await page.selectOption('#encodingSelect', 'auto');
  await page.waitForFunction((label) => document.querySelector('#readerLoading').classList.contains('hidden')
    && document.querySelector('#encodingBadge').textContent === label, encodingLabel(expected.encoding), { timeout: 20000 });
  await wait(page, 320);
  const back = await state(page);
  assert.equal(back.select, 'auto');
  assert.equal(back.badge, encodingLabel(expected.encoding));
  assert.equal(back.chapter, before.chapter);
  assert.equal(back.status, before.status);
  assert.equal(back.meta, before.meta);
  const { rec } = await recordByFileName(page);
  assert.equal(rec.encoding, expected.encoding);
  assert.equal(rec.encodingAuto, true);
  assert.equal(rec.chapterCount, CHAPTERS.length);
  assert.equal(rec.charCount, expected.totalChars);
  await page.click('#btnOpenSettings');
  await wait(page, 280);
});

await step('设置与滚动模式：主题/字体/滚动方式切换，滚轮与快捷键滚动', async () => {
  await page.click('#btnOpenSettings');
  await wait(page, 350);
  await page.click('#themeGrid [data-theme="eye"]');
  await page.click('#fontGrid [data-font="kai"]');
  await page.click('#modeSeg [data-mode="scroll"]');
  await wait(page, 520);
  let st = await state(page);
  assert.equal(st.theme, 'eye');
  assert.equal(st.mode, 'scroll');
  assert.match(st.scrollStatus, /^本章 \d+%$/);
  await page.click('#btnOpenSettings');
  await wait(page, 300);
  const metrics = await page.evaluate(() => {
    const vp = document.querySelector('#scrollViewport');
    return { scrollHeight: vp.scrollHeight, clientHeight: vp.clientHeight };
  });
  const scrollable = metrics.scrollHeight > metrics.clientHeight + 20;
  if (scrollable) {
    const box = await page.locator('#scrollViewport').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const top0 = (await state(page)).scrollTop;
    for (let i = 0; i < 6; i += 1) {
      await page.mouse.wheel(0, 140);
      await wait(page, 130);
    }
    await wait(page, 450);
    st = await state(page);
    assert.ok(st.scrollTop > top0 + 100, `wheel should scroll (${top0} -> ${st.scrollTop})`);
    const top1 = st.scrollTop;
    await page.keyboard.press('PageDown');
    await wait(page, 550);
    const scrolled = await state(page);
    assert.ok(scrolled.scrollTop >= top1, 'PageDown should move further down');
  }
  await page.keyboard.press('End');
  await wait(page, 900);
  st = await state(page);
  assert.equal(st.scrollStatus, '本章 100%');
  if (scrollable) {
    await page.keyboard.press('Home');
    await wait(page, 500);
    assert.equal((await state(page)).scrollStatus, '本章 0%');
  }
  // back to paged and reset appearance
  await page.click('#btnOpenSettings');
  await wait(page, 350);
  await page.click('#modeSeg [data-mode="paged"]');
  await wait(page, 420);
  await page.click('#btnResetSettings');
  await wait(page, 520);
  st = await state(page);
  assert.equal(st.mode, 'paged');
  assert.equal(st.theme, 'parchment');
  assert.equal(await page.locator('#fontSizeVal').textContent(), '20');
  assert.equal(await page.locator('#lineHeightVal').textContent(), '1.9');
  assert.equal(await page.locator('#widthVal').textContent(), '适中');
  await page.click('#btnOpenSettings');
  await wait(page, 280);
});

await step('章节跳转、翻页、返回书架更新阅读进度', async () => {
  await page.click('#btnOpenToc');
  await wait(page, 440);
  await page.fill('#tocFilter', JUMP.title);
  await wait(page, 260);
  assert.ok(await page.locator('.toc-item').count() >= 1);
  await page.locator('.toc-item').first().click();
  await page.waitForFunction((t) => document.querySelector('.chapter-title')?.textContent === t, JUMP.title, { timeout: 10000 });
  await wait(page, 440);
  await page.keyboard.press('ArrowRight');
  await wait(page, 520);
  const st = await state(page);
  beforeRestart = { chapter: st.chapter, status: st.status, meta: st.meta };
  await page.click('#btnBackShelf');
  await waitShelf(page);
  assert.equal(await page.locator('.hero-title').textContent(), expected.title);
  assert.ok((await page.locator('.hero-progress-text').textContent()).includes(`已读至 ${beforeRestart.chapter}`));
  assert.notEqual(await page.locator('.book-card').first().locator('.book-pct').textContent(), '未读');
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 5000 }).catch(() => {});
  assert.deepEqual(errors, []);
  await app.close();
});

await step('重启应用：进度、书签、设置持久化，删除书签并移除书籍', async () => {
  ({ app, page, errors } = await launch(DATA_DIR));
  assert.equal(await page.locator('.hero-title').textContent(), expected.title);
  await page.click('#heroSlot [data-action="hero-open"]');
  await waitReaderReady(page);
  const st = await state(page);
  assert.equal(st.chapter, beforeRestart.chapter);
  assert.equal(st.status, beforeRestart.status);
  assert.equal(st.meta, beforeRestart.meta);
  assert.equal(st.theme, 'parchment');
  assert.equal(st.mode, 'paged');
  // bookmark persisted from the previous session
  await page.click('#btnOpenToc');
  await wait(page, 440);
  await page.click('#tabBookmarks');
  await wait(page, 260);
  assert.equal(await page.locator('.bm-item').count(), 1);
  assert.ok((await page.locator('.bm-chapter').textContent()).includes(BIG.title));
  await page.locator('.bm-del').click();
  await wait(page, 280);
  assert.equal(await page.locator('.bookmark-empty').count(), 1);
  assert.equal(await page.locator('#bmCount').textContent(), '0');
  await page.keyboard.press('Escape');
  await wait(page, 250);
  await page.click('#btnBackShelf');
  await waitShelf(page);
  // remove the imported copy, keep the original user file
  const card = page.locator('.book-card').first();
  await openCardMenu(page, card);
  await page.locator('.popover-menu [data-menu-action="remove"]').click();
  await page.waitForSelector('#confirmModal:not(.hidden)');
  await page.click('#confirmOk');
  await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 1, null, { timeout: 6000 });
  await wait(page, 250);
  assert.equal(fs.existsSync(SOURCE_FILE), true, 'original TXT file must remain untouched');
  assert.equal(fs.statSync(SOURCE_FILE).size, SOURCE_SIZE);
  const lib = await page.evaluate(() => window.api.libraryLoad());
  assert.equal(lib.books.length, 1);
  assert.ok(!lib.books.some((b) => b.fileName === SOURCE_NAME));
  assert.deepEqual(errors, []);
  await app.close();
});

await closeApps();
if (!process.env.MOYUE_KEEP_TMP) {
  fs.rmSync(DATA_DIR, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  for (const f of failures) console.error(`\n--- ${f.name} ---\n${f.err.stack || f.err.message}`);
  process.exitCode = 1;
}
