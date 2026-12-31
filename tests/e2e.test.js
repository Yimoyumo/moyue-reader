import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';
import electronPath from 'electron';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FIXTURES = path.join(__dirname, 'fixtures');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'moyue-e2e-'));
const IS_LINUX = process.platform === 'linux';

let passed = 0;
let failed = 0;
const failures = [];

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

// ---------------------------------------------------------------------------
// Fixture generation
// ---------------------------------------------------------------------------
function chineseNumber(n) {
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const units = ['', '十', '百', '千'];
  if (n === 0) return '零';
  let out = '';
  const str = String(n);
  const len = str.length;
  let zeroPending = false;
  for (let i = 0; i < len; i += 1) {
    const d = Number(str[i]);
    const pos = len - 1 - i;
    if (d === 0) {
      zeroPending = out.length > 0;
      continue;
    }
    if (zeroPending && out.length > 0) { out += '零'; zeroPending = false; }
    if (!(d === 1 && pos === 1 && out.length === 0)) out += digits[d];
    out += units[pos];
  }
  return out || '零';
}

function buildLongNovel() {
  const lines = ['《长夜行舟》', '作者：江屿', '简介：', '长夜漫漫，有人撑灯，有人行舟。', '这是一个关于远行的故事。', '', '第一卷', ''];
  const subjects = ['渡口', '灯影', '潮水', '旧船', '远山', '雾色', '钟声', '石桥', '归鸟', '长街'];
  for (let i = 1; i <= 320; i += 1) {
    lines.push(`第${chineseNumber(i)}章 夜行${i}`, '');
    if (i === 280) {
      // A huge chapter for pagination & search tests (~300 paragraphs).
      for (let p = 1; p <= 320; p += 1) {
        if (p === 168) {
          lines.push('　　船队绕过礁石的时候，灯火在第七码头亮起，像一枚不肯沉没的月亮。', '');
        } else {
          lines.push(`　　这是第二八零章的第${p}段。夜色压在江面上，远处的渔火一明一灭，像谁在黑暗里轻轻眨眼。船桨划开水面，涟漪一圈圈荡向岸边，把细碎的星光揉成一片温柔的白。`, '');
        }
      }
    } else {
      const count = 8 + (i % 5);
      for (let p = 1; p <= count; p += 1) {
        const s = subjects[(i + p) % subjects.length];
        lines.push(`　　这是第${i}章的第${p}段。${s}边的风带着潮湿的凉意，旅人收起伞，沿着石板路慢慢往前走。他在心里数着远处的灯，一盏、两盏、三盏，直到最后一盏也融进了夜色里。`, '');
      }
    }
  }
  return lines.join('\n');
}

function prepareFiles() {
  const dir = path.join(TMP, 'fixtures');
  fs.mkdirSync(dir, { recursive: true });

  // GBK & Big5 fixtures get download-style filenames to test in-file title detection.
  const gbk = path.join(dir, 'download_1024.txt');
  const big5 = path.join(dir, 'book_9527.txt');
  fs.copyFileSync(path.join(FIXTURES, 'mist-harbor-gbk.txt'), gbk);
  fs.copyFileSync(path.join(FIXTURES, 'seaside-cafe-big5.txt'), big5);

  const utf16Text = [
    '《星河旅馆》', '作者：苏木', '',
    '第一章 夜班前台', '',
    '　　星河旅馆开在城郊的公路尽头，招牌上的灯坏了两颗，远远看去像一排没睡醒的星星。', '',
    '　　林澈第一天来上夜班，前台的老钟正好敲了十二下。', '',
    '第二章 凌晨三点的客人', '',
    '　　凌晨三点，门上的风铃忽然响了。一个穿着旧风衣的客人站在柜台前，肩上落着细碎的雨。', '',
    '　　“还有房间吗？”他问。林澈点点头，把最后一把钥匙推了过去。', '',
    '第三章 天亮之前', '',
    '　　天快亮的时候，客人下楼来退房。他在留言簿上写了一行字：谢谢你们替旅人留了一盏灯。', '',
    '　　林澈把留言簿合上，窗外的天色正一点点亮起来。', '',
  ].join('\n');
  const utf16 = path.join(dir, 'xinghe_utf16.txt');
  fs.writeFileSync(utf16, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(utf16Text, 'utf16le')]));

  const long = path.join(dir, 'changye.txt');
  fs.writeFileSync(long, buildLongNovel(), 'utf8');

  const noChapters = path.join(dir, '无章节散文.txt');
  const paras = [];
  for (let i = 1; i <= 200; i += 1) {
    paras.push(`第${i}段。清晨的集市从一声吆喝开始，卖花的姑娘把沾着露水的栀子花一枝枝码进竹篮，旁边的老人支起茶摊，铜壶里的水咕嘟咕嘟地响。这条街不长，却装得下许多人的一生。`);
  }
  fs.writeFileSync(noChapters, paras.join('\n\n'), 'utf8');

  const dropped = path.join(dir, 'drop_import.txt');
  fs.writeFileSync(dropped, [
    '《拖进来的书》', '作者：阿拖', '',
    '第一章 窗口', '',
    '　　把文件拖进窗口，它就成了书架的一部分。', '',
    '第二章 书签', '',
    '　　读到哪里，就在哪里停一停。', '',
  ].join('\n'), 'utf8');

  return { dir, gbk, big5, utf16, long, noChapters, dropped };
}

// ---------------------------------------------------------------------------
// App helpers
// ---------------------------------------------------------------------------
const launchedApps = new Set();
async function closeAllApps() {
  for (const a of Array.from(launchedApps)) {
    try { await a.close(); } catch (_) { /* ignore */ }
    launchedApps.delete(a);
  }
}

// Use the minimum supported window size for deterministic pagination across
// platforms/fonts (the chapter still spans 5+ pages), and loosen layout checks
// so the suite doesn't depend on the host screen resolution or CJK fonts.
function seedWindowState(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const statePath = path.join(dataDir, 'window-state.json');
  if (!fs.existsSync(statePath)) {
    fs.writeFileSync(statePath, JSON.stringify({ width: 1000, height: 660, maximized: false }), 'utf8');
  }
}

async function launchApp(dataDir) {
  await closeAllApps();
  seedWindowState(dataDir);
  const env = { ...process.env, MOYUE_DATA_DIR: dataDir };
  if (IS_LINUX) {
    // Linux CI/dev containers often cannot use Chromium's SUID sandbox.
    env.ELECTRON_DISABLE_SANDBOX = '1';
  }
  const app = await electron.launch({
    executablePath: electronPath,
    args: IS_LINUX ? ['.', '--no-sandbox'] : ['.'],
    cwd: ROOT,
    env,
    timeout: 45000,
  });
  launchedApps.add(app);
  app.on('close', () => launchedApps.delete(app));
  const page = await app.firstWindow({ timeout: 30000 });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  const cdp = await page.context().newCDPSession(page);
  await page.waitForFunction(() => document.body && !document.body.classList.contains('booting'), null, { timeout: 20000 });
  await page.waitForTimeout(250);
  return { app, page, cdp, errors };
}

async function stubDialog(app, paths) {
  await app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths });
  }, paths);
}

async function waitToastsGone(page, timeout = 5000) {
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout }).catch(() => {});
}

async function waitReaderReady(page) {
  await page.waitForFunction(() => {
    const view = document.querySelector('#readerView');
    if (!view.classList.contains('active')) return false;
    if (!document.querySelector('#readerLoading').classList.contains('hidden')) return false;
    return Boolean(view.querySelector('.chapter-content'));
  }, null, { timeout: 30000 });
  await page.waitForTimeout(180);
}

async function waitShelf(page) {
  await page.waitForFunction(() => document.body.classList.contains('mode-shelf') && !document.querySelector('#shelfView').classList.contains('hidden'), null, { timeout: 10000 });
  await page.waitForTimeout(160);
}

async function openBookByTitle(page, title) {
  const card = page.locator('.book-card', { hasText: title }).first();
  await card.locator('.cover-btn').click();
  await waitReaderReady(page);
}

async function openCardMenu(page, card) {
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  // Let the hover lift transition finish before clicking the moving button.
  await page.waitForTimeout(480);
  await card.locator('.card-menu-btn').click();
  await page.waitForSelector('.popover-menu', { state: 'visible', timeout: 4000 });
  await page.waitForTimeout(100);
}

async function readerState(page) {
  return page.evaluate(() => {
    const view = document.querySelector('#readerView');
    return {
      view: document.body.classList.contains('mode-reader') ? 'reader' : 'shelf',
      mode: view.dataset.mode,
      chapter: view.querySelector('.chapter-title')?.textContent || '',
      status: document.querySelector('#pageStatus').textContent,
      scrollStatus: document.querySelector('#scrollStatus').textContent,
      meta: document.querySelector('#rtBookMeta').textContent,
      marks: view.querySelectorAll('mark.hit').length,
      currentMarks: view.querySelectorAll('mark.current').length,
      theme: document.body.dataset.theme,
      encodingBadge: document.querySelector('#encodingBadge').textContent,
      encodingSelect: document.querySelector('#encodingSelect').value,
      pageTrackWidth: document.querySelector('#pageTrack').style.width,
      pageTransform: document.querySelector('#pageTrack').style.transform,
      scrollTop: document.querySelector('#scrollViewport').scrollTop,
    };
  });
}

async function openSearchByShortcut(page) {
  await page.keyboard.press('Control+f');
  await page.waitForFunction(() => !document.querySelector('#searchModal').classList.contains('hidden')
    && document.activeElement === document.querySelector('#searchInput'), null, { timeout: 4000 });
}

// ===========================================================================
// Part A — built-in sample, navigation, search, bookmarks, TOC, settings,
//          scroll mode, wheel paging, persistence across restarts
// ===========================================================================
console.log('\nPart A · 阅读器基础功能与持久化');
const dataA = path.join(TMP, 'dataA');
let savedA = null;

{
  let { app, page, cdp, errors } = await launchApp(dataA);
  let sampleTotal = 0;
  const centerOfPage = async () => {
    const box = await page.locator('#pageViewport').boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
  };

  await step('首次启动：显示示例书与书架统计', async () => {
    assert.match(await page.title(), /墨阅/);
    assert.equal(await page.locator('.book-card').count(), 1);
    assert.equal(await page.locator('.book-title').first().textContent(), '云边书店');
    assert.equal(await page.locator('.hero-title').textContent(), '云边书店');
    assert.match(await page.locator('#shelfStats').textContent(), /共 1 本藏书/);
    assert.equal(await page.locator('.book-pct').first().textContent(), '未读');
  });

  await step('打开示例书：章节解析与分页布局正确', async () => {
    await page.click('#heroSlot [data-action="hero-open"]');
    await waitReaderReady(page);
    const st = await readerState(page);
    assert.equal(st.view, 'reader');
    assert.equal(st.mode, 'paged');
    assert.equal(st.chapter, '第一章 雨天的旧书');
    assert.match(st.status, /^1 \/ \d+$/);
    sampleTotal = Number(st.status.split('/')[1].trim());
    assert.ok(sampleTotal >= 4, `sample chapter should span at least 4 pages, got ${sampleTotal}`);
    assert.match(st.meta, /^第 1 \/ 6 章 · \d+%$/);
    const geom = await page.evaluate(() => ({
      trackW: document.querySelector('#pageTrack').scrollWidth,
      vpW: document.querySelector('#pageViewport').clientWidth,
      cols: Math.round(document.querySelector('#pageTrack').scrollWidth / document.querySelector('#pageViewport').clientWidth),
    }));
    assert.equal(geom.cols, sampleTotal);
    assert.equal(geom.trackW, geom.vpW * sampleTotal);
  });

  await step('鼠标滚轮上下滚动可翻页；连续惯性只翻一页', async () => {
    const c = await centerOfPage();
    await page.mouse.move(c.x, c.y);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(520);
    assert.equal((await readerState(page)).status, `2 / ${sampleTotal}`);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(70);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(480);
    assert.equal((await readerState(page)).status, `3 / ${sampleTotal}`, 'continuation of the same scroll gesture should not skip another page');
    await page.waitForTimeout(260);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(520);
    assert.equal((await readerState(page)).status, `4 / ${sampleTotal}`);
    await page.waitForTimeout(260);
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(520);
    assert.equal((await readerState(page)).status, `3 / ${sampleTotal}`);
  });

  await step('方向键（含 ↑ ↓）与点击页面两侧翻页', async () => {
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(420);
    assert.equal((await readerState(page)).status, `2 / ${sampleTotal}`);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(420);
    assert.equal((await readerState(page)).status, `3 / ${sampleTotal}`);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(420);
    assert.equal((await readerState(page)).status, `2 / ${sampleTotal}`);

    const c = await centerOfPage();
    await page.mouse.click(c.box.x + c.box.width * 0.9, c.y);
    await page.waitForTimeout(720);
    assert.equal((await readerState(page)).status, `3 / ${sampleTotal}`);
    await page.mouse.click(c.box.x + c.box.width * 0.1, c.y);
    await page.waitForTimeout(720);
    assert.equal((await readerState(page)).status, `2 / ${sampleTotal}`);

    // Double click selects text instead of turning a page.
    await page.mouse.dblclick(c.box.x + c.box.width * 0.88, c.y);
    await page.waitForTimeout(700);
    assert.equal((await readerState(page)).status, `2 / ${sampleTotal}`);
  });

  await step('章节边界：末页翻到下一章，上一章/下一章按钮可用', async () => {
    await page.keyboard.press('End');
    await page.waitForTimeout(350);
    assert.equal((await readerState(page)).status, `${sampleTotal} / ${sampleTotal}`);
    await page.keyboard.press('Home');
    await page.waitForTimeout(350);
    assert.equal((await readerState(page)).status, `1 / ${sampleTotal}`);
    assert.equal(await page.locator('#btnPrevChapter').isDisabled(), true);
    await page.keyboard.press('End');
    await page.waitForTimeout(300);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(450);
    let st = await readerState(page);
    assert.equal(st.chapter, '第二章 没有名字的读者');
    assert.match(st.status, /^1 \/ \d+$/);
    assert.equal(await page.locator('#btnPrevChapter').isDisabled(), false);
    await page.click('#btnPrevChapter');
    await page.waitForTimeout(450);
    st = await readerState(page);
    assert.equal(st.chapter, '第一章 雨天的旧书');
    assert.equal(st.status, `1 / ${sampleTotal}`);
  });

  await step('书签：添加、书签列表、点击跳转、删除', async () => {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(420);
    assert.equal((await readerState(page)).status, `2 / ${sampleTotal}`);
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(220);
    assert.equal(await page.locator('#btnBookmark').getAttribute('class').then((c) => c.includes('active')), true);
    assert.equal(await page.locator('#bmLabel').textContent(), '已加书签');
    assert.equal(await page.locator('#bmCount').textContent(), '1');
    await page.click('#btnOpenToc');
    await page.waitForTimeout(380);
    await page.click('#tabBookmarks');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.bm-item').count(), 1);
    const excerpt = (await page.locator('.bm-excerpt').first().textContent()).trim();
    assert.ok(excerpt.length >= 6, 'bookmark excerpt should not be empty');
    assert.match(await page.locator('.bm-chapter').first().textContent(), /第一章/);
    await page.locator('.bm-item').first().click();
    await page.waitForTimeout(450);
    let st = await readerState(page);
    assert.equal(st.chapter, '第一章 雨天的旧书');
    assert.equal(st.status, `2 / ${sampleTotal}`);
    assert.equal(await page.locator('#btnBookmark').getAttribute('class').then((c) => c.includes('active')), true);
  });

  await step('全书搜索：结果统计、回车跳转、高亮、清除高亮', async () => {
    await openSearchByShortcut(page);
    await page.keyboard.type('灯塔');
    await page.waitForFunction(() => document.querySelectorAll('.search-result').length > 0, null, { timeout: 5000 });
    assert.equal(await page.locator('#searchMeta').textContent(), '共找到 24 处匹配');
    assert.equal(await page.locator('.search-result').count(), 24);
    // Arrow selection then jump (index 1 = second hit, still in chapter 1)
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(650);
    assert.equal(await page.locator('#searchModal').getAttribute('class').then((c) => c.includes('hidden')), true);
    const st = await readerState(page);
    assert.equal(st.currentMarks, 1);
    assert.ok(st.marks >= 1);
    const visible = await page.evaluate(() => {
      const m = document.querySelector('mark.current');
      if (!m) return false;
      const r = m.getBoundingClientRect();
      const vp = document.querySelector('#pageViewport').getBoundingClientRect();
      return r.left >= vp.left - 2 && r.right <= vp.right + 2 && r.top >= vp.top - 2 && r.bottom <= vp.bottom + 2;
    });
    assert.equal(visible, true, 'the current search hit should be on the visible page');
    // Reopen, highlights are prefilled; clear highlight
    await openSearchByShortcut(page);
    await page.waitForFunction(() => document.querySelector('#searchInput').value === '灯塔');
    await page.waitForTimeout(200);
    await page.click('#btnClearHighlight');
    await page.waitForTimeout(350);
    assert.equal((await readerState(page)).marks, 0);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#searchModal').getAttribute('class').then((c) => c.includes('hidden')), true);
  });

  await step('目录：跳转、筛选、再次打开时恢复完整目录', async () => {
    // Go back to chapter 1 first
    await page.click('#btnOpenToc');
    await page.waitForTimeout(440);
    assert.equal(await page.locator('.toc-item').count(), 6);
    assert.equal(await page.locator('.toc-item.active').textContent().then((t) => t.includes('第一章')), true);
    await page.locator('.toc-item').nth(4).click();
    await page.waitForTimeout(450);
    let st = await readerState(page);
    assert.equal(st.chapter, '第五章 云散的时候');
    // reopen: filter cleared
    await page.click('#btnOpenToc');
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#tocFilter').inputValue(), '');
    assert.match(await page.locator('.toc-item.active').textContent(), /第五章/);
    await page.fill('#tocFilter', '后记');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.toc-item').count(), 1);
    await page.locator('.toc-item').first().click();
    await page.waitForTimeout(450);
    assert.equal((await readerState(page)).chapter, '后记 写给推门进来的人');
    await page.click('#btnOpenToc');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.toc-item').count(), 6);
    assert.equal(await page.locator('#tocFilter').inputValue(), '');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(260);
    // back to chapter 1
    await page.click('#btnOpenToc');
    await page.waitForTimeout(300);
    await page.locator('.toc-item').first().click();
    await page.waitForTimeout(450);
    assert.equal((await readerState(page)).chapter, '第一章 雨天的旧书');
  });

  await step('阅读设置：主题、字体、字号、行距、版心、缩进、滚动/翻页切换、重置', async () => {
    await page.click('#btnOpenSettings');
    await page.waitForTimeout(380);
    await page.click('#themeGrid [data-theme="night"]');
    await page.waitForTimeout(250);
    assert.equal((await readerState(page)).theme, 'night');
    assert.equal(await page.locator('#themeName').textContent(), '夜读');
    await page.click('#fontGrid [data-font="kai"]');
    await page.waitForTimeout(200);
    assert.match(await page.locator('#readerView').evaluate((el) => el.style.getPropertyValue('--reader-font-family')), /Kai/i);
    await page.click('#fontPlus');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#fontSizeVal').textContent(), '21');
    await page.locator('#lineHeightRange').evaluate((el) => { el.value = '2.05'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#lineHeightVal').textContent(), '2.05');
    await page.click('#widthSeg [data-width="900"]');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#readerView').evaluate((el) => el.style.getPropertyValue('--page-width')), '900px');
    await page.click('#indentSwitch');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.chapter-content').evaluate((el) => el.classList.contains('no-indent')), true);
    await page.click('#indentSwitch');
    await page.waitForTimeout(200);

    // Switch to scroll mode
    await page.click('#modeSeg [data-mode="scroll"]');
    await page.waitForTimeout(450);
    let st = await readerState(page);
    assert.equal(st.mode, 'scroll');
    assert.match(st.scrollStatus, /^本章 \d+%$/);
    assert.equal(await page.locator('#pageViewport').evaluate((el) => getComputedStyle(el).display), 'none');
    assert.equal(await page.locator('#scrollViewport').evaluate((el) => getComputedStyle(el).display), 'block');
    await page.click('#btnOpenSettings');
    await page.waitForTimeout(300);

    // Scroll with the wheel and with keys
    const sbox = await page.locator('#scrollViewport').boundingBox();
    await page.mouse.move(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2);
    for (let i = 0; i < 2; i += 1) { await page.mouse.wheel(0, 110); await page.waitForTimeout(140); }
    await page.waitForTimeout(350);
    st = await readerState(page);
    assert.ok(st.scrollTop > 60, `wheel should scroll in scroll mode, got ${st.scrollTop}`);
    const stBefore = st.scrollStatus;
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(450);
    const afterDown = await readerState(page);
    assert.ok(afterDown.scrollTop > st.scrollTop, `ArrowDown should scroll further (${st.scrollTop} -> ${afterDown.scrollTop})`);
    await page.keyboard.press('End');
    await page.waitForTimeout(900);
    st = await readerState(page);
    assert.equal(st.scrollStatus, '本章 100%');
    assert.equal(await page.locator('.chapter-end-btn').count(), 1);
    assert.match(stBefore, /^本章 \d+%$/);
    await page.click('.chapter-end-btn');
    await page.waitForTimeout(500);
    st = await readerState(page);
    assert.equal(st.chapter, '第二章 没有名字的读者');
    assert.ok(st.scrollTop < 5, 'new chapter should start at the top');

    // Switch back to paged mode, then reset everything
    await page.click('#btnOpenSettings');
    await page.waitForTimeout(350);
    await page.click('#modeSeg [data-mode="paged"]');
    await page.waitForTimeout(450);
    assert.equal((await readerState(page)).mode, 'paged');
    assert.match((await readerState(page)).status, /^1 \/ \d+$/);
    await page.click('#btnResetSettings');
    await page.waitForTimeout(500);
    st = await readerState(page);
    assert.equal(st.theme, 'parchment');
    assert.equal(st.mode, 'paged');
    assert.equal(await page.locator('#fontSizeVal').textContent(), '20');
    assert.equal(await page.locator('#lineHeightVal').textContent(), '1.9');
    assert.equal(await page.locator('#widthVal').textContent(), '适中');
    assert.equal(await page.locator('#themeName').textContent(), '羊皮纸');
    assert.equal(await page.locator('#indentSwitch').getAttribute('aria-checked'), 'true');

    // Customize once more for the persistence check
    await page.click('#themeGrid [data-theme="eye"]');
    await page.click('#fontPlus');
    await page.click('#fontPlus');
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#fontSizeVal').textContent(), '22');
    assert.equal((await readerState(page)).theme, 'eye');
    await page.click('#btnOpenSettings');
    await page.waitForTimeout(300);
  });

  await step('阅读进度：跳转章节、翻页并返回书架更新进度', async () => {
    await page.click('#btnOpenToc');
    await page.waitForTimeout(440);
    await page.locator('.toc-item').nth(2).click();
    await page.waitForTimeout(480);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(420);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(460);
    const st = await readerState(page);
    assert.equal(st.chapter, '第三章 阁楼上的铁皮盒');
    assert.match(st.status, /^[23] \/ \d+$/);
    assert.match(st.meta, /^第 3 \/ 6 章 · \d+%$/);
    savedA = { chapter: st.chapter, status: st.status, meta: st.meta };
    await page.click('#btnBackShelf');
    await waitShelf(page);
    assert.equal(await page.locator('.hero-title').textContent(), '云边书店');
    assert.match(await page.locator('.hero-progress-text').textContent(), /已读至 第三章 阁楼上的铁皮盒/);
    assert.match(await page.locator('.hero-eyebrow').textContent(), /继续阅读/);
    const pct = await page.locator('.book-pct').first().textContent();
    assert.notEqual(pct, '未读');
    assert.match(pct, /^\d+%$/);
    assert.equal(await page.locator('.hero-actions .btn-hero-ghost').count(), 1, 'partial progress shows 从头开始');
    await waitToastsGone(page);
    assert.deepEqual(errors, []);
    await app.close();
    void cdp;
  });

  // ---- restart: persistence ----
  ({ app, page, cdp, errors } = await launchApp(dataA));
  await step('重启后：阅读进度、主题、字号与书签均保留', async () => {
    assert.equal(await page.locator('.hero-title').textContent(), '云边书店');
    assert.equal(await page.locator('#heroSlot [data-action="hero-open"]').count(), 1);
    await page.click('#heroSlot [data-action="hero-open"]');
    await waitReaderReady(page);
    const st = await readerState(page);
    assert.equal(st.chapter, savedA.chapter);
    assert.equal(st.status, savedA.status);
    assert.equal(st.meta, savedA.meta);
    assert.equal(st.theme, 'eye');
    assert.equal(await page.locator('#readerView').evaluate((el) => el.style.getPropertyValue('--reader-font-size')), '22px');
    assert.equal(await page.locator('#fontSizeVal').textContent(), '22');
    // bookmark from previous session
    await page.click('#btnOpenToc');
    await page.waitForTimeout(350);
    await page.click('#tabBookmarks');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.bm-item').count(), 1);
    await page.locator('.bm-del').click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.bm-item').count(), 0);
    assert.equal(await page.locator('.bookmark-empty').count(), 1);
    assert.equal(await page.locator('#bmCount').textContent(), '0');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    // toggling bookmark at a non-bookmarked page adds one; stack check
    await page.click('#btnOpenToc');
    await page.waitForTimeout(300);
    await page.click('#tabBookmarks');
    await page.waitForTimeout(200);
    // bookmark count only in the tab badge
    assert.equal(await page.locator('#bmCount').textContent(), '0');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert.deepEqual(errors, []);
    await app.close();
  });
}

// ===========================================================================
// Part B — imports, encodings, long novel, TOC/search/bookmark, shelf ops,
//          drag & drop, pin/sort/filter, removal & empty state
// ===========================================================================
console.log('\nPart B · 导入、编码、长篇与书架管理');
const dataB = path.join(TMP, 'dataB');
const files = prepareFiles();

{
  const { app, page, cdp, errors } = await launchApp(dataB);

  await step('批量导入：GBK / Big5 / UTF-16 / 长篇 / 无章节文本', async () => {
    await stubDialog(app, [files.gbk, files.big5, files.utf16, files.long, files.noChapters]);
    await page.click('.shelf-actions [data-action="import"]');
    await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 6, null, { timeout: 30000 });
    await waitToastsGone(page);
    const titles = await page.locator('.book-title').allTextContents();
    assert.deepEqual(new Set(titles), new Set(['云边书店', '雾港来信', '海邊的咖啡館', '星河旅馆', '长夜行舟', '无章节散文']));
    const authors = await page.locator('.book-author').allTextContents();
    for (const a of ['顾南', '陳青', '苏木', '江屿']) assert.ok(authors.includes(a), `missing author ${a}`);
    const lib = await page.evaluate(() => window.api.libraryLoad());
    const byTitle = Object.fromEntries(lib.books.map((b) => [b.title, b]));
    assert.equal(byTitle['雾港来信'].encoding, 'gb18030');
    assert.equal(byTitle['雾港来信'].chapterCount, 4);
    assert.equal(byTitle['海邊的咖啡館'].encoding, 'big5');
    assert.equal(byTitle['海邊的咖啡館'].chapterCount, 3);
    assert.equal(byTitle['星河旅馆'].encoding, 'utf-16le');
    assert.equal(byTitle['星河旅馆'].chapterCount, 3);
    assert.equal(byTitle['长夜行舟'].encoding, 'utf-8');
    assert.equal(byTitle['长夜行舟'].chapterCount, 321);
    assert.ok(byTitle['无章节散文'].chapterCount >= 3);
    assert.equal(byTitle['无章节散文'].title, '无章节散文');
    // original files remain untouched + copies exist in app storage
    for (const f of [files.gbk, files.big5, files.utf16, files.long, files.noChapters]) assert.ok(fs.existsSync(f));
    const stored = fs.readdirSync(path.join(dataB, 'library', 'books'));
    assert.ok(stored.length >= 6);
  });

  await step('GBK 长书打开、章节跳转、手动切换编码后恢复原位置', async () => {
    await openBookByTitle(page, '雾港来信');
    let st = await readerState(page);
    assert.equal(st.chapter, '第一章 潮声');
    assert.equal(st.encodingBadge, 'GB18030 / GBK');
    assert.equal(st.encodingSelect, 'auto');
    assert.ok((await page.locator('.chapter-content p').first().textContent()).includes('雾港的清晨总是从潮声开始的'));
    // go to chapter 3
    await page.click('#btnOpenToc');
    await page.waitForTimeout(460);
    assert.equal(await page.locator('.toc-item').count(), 4);
    await page.locator('.toc-item').nth(2).click();
    await page.waitForFunction(() => document.querySelector('.chapter-title')?.textContent === '第三章 没有地址的信', null, { timeout: 5000 });
    await page.waitForTimeout(300);
    const before = await readerState(page);
    assert.equal(before.chapter, '第三章 没有地址的信');
    const pageBefore = before.status;
    const metaBefore = before.meta;
    // switch encoding to Big5 via settings
    await page.click('#btnOpenSettings');
    await page.waitForTimeout(320);
    await page.selectOption('#encodingSelect', 'big5');
    await page.waitForFunction(() => document.querySelector('#readerLoading').classList.contains('hidden') && document.querySelector('#encodingBadge').textContent === 'Big5', null, { timeout: 10000 });
    await page.waitForTimeout(250);
    let wrong = await readerState(page);
    assert.equal(wrong.encodingSelect, 'big5');
    assert.equal(wrong.encodingBadge, 'Big5');
    assert.notEqual(wrong.chapter, before.chapter);
    // back to auto detection
    await page.selectOption('#encodingSelect', 'auto');
    await page.waitForFunction(() => document.querySelector('#readerLoading').classList.contains('hidden') && document.querySelector('#encodingBadge').textContent === 'GB18030 / GBK', null, { timeout: 10000 });
    await page.waitForTimeout(300);
    let back = await readerState(page);
    assert.equal(back.encodingSelect, 'auto');
    assert.equal(back.chapter, before.chapter);
    assert.equal(back.status, pageBefore, 'page position should be preserved across encoding changes');
    assert.equal(back.meta, metaBefore);
    const persisted = (await page.evaluate(() => window.api.libraryLoad())).books.find((b) => b.title === '雾港来信');
    assert.equal(persisted.encodingAuto, true);
    assert.equal(persisted.encoding, 'gb18030');
    await page.click('#btnOpenSettings');
    await page.waitForTimeout(250);
    await page.click('#btnBackShelf');
    await waitShelf(page);
    const card = page.locator('.book-card', { hasText: '雾港来信' }).first();
    assert.match(await card.locator('.book-pct').textContent(), /^\d+%$/);
  });

  await step('Big5 繁体书正确导入与阅读', async () => {
    await openBookByTitle(page, '海邊的咖啡館');
    const st = await readerState(page);
    assert.equal(st.chapter, '第一章 霧裡的店');
    assert.equal(st.encodingBadge, 'Big5');
    assert.ok((await page.locator('.chapter-content p').first().textContent()).includes('清晨六點'));
    await page.click('#btnBackShelf');
    await waitShelf(page);
  });

  await step('UTF-16 书籍正确解析章节并计入书架', async () => {
    await openBookByTitle(page, '星河旅馆');
    let st = await readerState(page);
    assert.equal(st.chapter, '第一章 夜班前台');
    assert.equal(st.encodingBadge, 'UTF-16 LE');
    assert.ok((await page.locator('.chapter-content p').first().textContent()).includes('星河旅馆开在城郊'));
    await page.click('#btnOpenToc');
    await page.waitForTimeout(320);
    assert.equal(await page.locator('.toc-item').count(), 3);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(220);
    await page.click('#btnBackShelf');
    await waitShelf(page);
  });

  await step('长篇（321 章）：目录分批加载、筛选与超长章节分页', async () => {
    await openBookByTitle(page, '长夜行舟');
    let st = await readerState(page);
    assert.equal(st.chapter, '简介');
    assert.match(st.meta, /^第 1 \/ 321 章/);
    await page.click('#btnOpenToc');
    await page.waitForTimeout(380);
    assert.equal(await page.locator('.toc-item').count(), 300);
    assert.equal(await page.locator('.toc-load-more').count(), 1);
    await page.locator('.toc-load-more').click();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.toc-item').count(), 321);
    assert.equal(await page.locator('.toc-load-more').count(), 0);
    await page.fill('#tocFilter', '夜行280');
    await page.waitForTimeout(220);
    assert.equal(await page.locator('.toc-item').count(), 1);
    await page.locator('.toc-item').first().click();
    await page.waitForFunction(() => document.querySelector('.chapter-title')?.textContent.includes('第二百八十章'), null, { timeout: 10000 });
    await page.waitForTimeout(500);
    st = await readerState(page);
    assert.match(st.status, /^1 \/ \d+$/);
    const pages = Number(st.status.split('/')[1].trim());
    assert.ok(pages >= 20, `huge chapter should have many pages, got ${pages}`);
    // reopen TOC → filter cleared, first batch shown, active chapter present
    await page.click('#btnOpenToc');
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#tocFilter').inputValue(), '');
    assert.equal(await page.locator('.toc-item').count(), 300);
    assert.equal(await page.locator('.toc-load-more').count(), 1);
    assert.equal(await page.locator('.toc-item.active').textContent().then((t) => t.includes('第二百八十章')), true);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  });

  await step('长篇检索：定位到长章节中的标记并保持可见', async () => {
    // from page 1, search a phrase in the middle of the huge chapter
    await openSearchByShortcut(page);
    await page.keyboard.type('第七码头');
    await page.waitForFunction(() => document.querySelectorAll('.search-result').length > 0, null, { timeout: 15000 });
    assert.equal(await page.locator('#searchMeta').textContent(), '共找到 1 处匹配');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(650);
    const st = await readerState(page);
    assert.equal(st.currentMarks, 1);
    assert.notEqual(st.status, '1 / ' + (st.status.split('/')[1] || '').trim(), 'should move to the page containing the hit');
    const visible = await page.evaluate(() => {
      const m = document.querySelector('mark.current');
      if (!m) return false;
      const r = m.getBoundingClientRect();
      const vp = document.querySelector('#pageViewport').getBoundingClientRect();
      return r.left >= vp.left - 2 && r.right <= vp.right + 2 && r.top >= vp.top - 2 && r.bottom <= vp.bottom + 2;
    });
    assert.equal(visible, true);
    // add bookmark here
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#bmLabel').textContent(), '已加书签');
    const hitState = await readerState(page);
    // open TOC > bookmarks, verify, jump back, delete
    await page.click('#btnOpenToc');
    await page.waitForTimeout(350);
    await page.click('#tabBookmarks');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.bm-item').count(), 1);
    assert.match(await page.locator('.bm-chapter').textContent(), /第二百八十章/);
    assert.ok((await page.locator('.bm-excerpt').textContent()).trim().length > 10);
    // jump elsewhere then back via bookmark
    await page.click('#tabChapters');
    await page.waitForTimeout(250);
    await page.locator('.toc-item').first().click();
    await page.waitForTimeout(430);
    assert.equal((await readerState(page)).chapter, '简介');
    await page.click('#btnOpenToc');
    await page.waitForTimeout(320);
    await page.click('#tabBookmarks');
    await page.waitForTimeout(230);
    await page.locator('.bm-item').first().click();
    await page.waitForTimeout(480);
    const jumped = await readerState(page);
    assert.equal(jumped.chapter, hitState.chapter);
    assert.equal(jumped.status, hitState.status);
    await page.click('#btnOpenToc');
    await page.waitForTimeout(320);
    await page.click('#tabBookmarks');
    await page.waitForTimeout(220);
    await page.locator('.bm-del').click();
    await page.waitForTimeout(260);
    assert.equal(await page.locator('.bookmark-empty').count(), 1);
    assert.equal(await page.locator('#bmCount').textContent(), '0');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  });

  await step('高频字搜索上限提示与关闭', async () => {
    await page.keyboard.press('Control+f');
    await page.waitForFunction(() => !document.querySelector('#searchModal').classList.contains('hidden') && document.activeElement === document.querySelector('#searchInput'), null, { timeout: 4000 });
    await page.fill('#searchInput', '的');
    await page.waitForFunction(() => document.querySelector('#searchMeta').textContent.includes('999+'), null, { timeout: 15000 });
    assert.equal(await page.locator('.search-result').count(), 120);
    assert.match(await page.locator('#searchMeta').textContent(), /共找到 999\+ 处匹配，显示前 120 处/);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(230);
    await page.click('#btnBackShelf');
    await waitShelf(page);
    assert.equal(await page.locator('.hero-title').textContent(), '长夜行舟');
    assert.match(await page.locator('.hero-progress-text').textContent(), /已读至/);
  });

  await step('从头开始：清除当前进度并回到第一章', async () => {
    const card = page.locator('.book-card', { hasText: '长夜行舟' }).first();
    await openCardMenu(page, card);
    assert.equal(await page.locator('.popover-menu [data-menu-action="restart"]').count(), 1);
    await page.locator('.popover-menu [data-menu-action="restart"]').click();
    await waitReaderReady(page);
    let st = await readerState(page);
    assert.equal(st.chapter, '简介');
    assert.match(st.status, /^1 \/ \d+$/);
    assert.match(st.meta, /^第 1 \/ 321 章/);
    await page.click('#btnBackShelf');
    await waitShelf(page);
    // opening again continues from the restart position
    await openBookByTitle(page, '长夜行舟');
    st = await readerState(page);
    assert.equal(st.chapter, '简介');
    await page.click('#btnBackShelf');
    await waitShelf(page);
  });

  await step('置顶、排序与书架搜索', async () => {
    const sample = page.locator('.book-card', { hasText: '云边书店' }).first();
    await openCardMenu(page, sample);
    await page.locator('.popover-menu [data-menu-action="pin"]').click();
    await page.waitForTimeout(350);
    assert.equal(await page.locator('.book-card').first().locator('.book-title').textContent(), '云边书店');
    assert.equal(await page.locator('.book-card').first().locator('.book-card-pin').count(), 1);
    // unpin
    const pinnedCard = page.locator('.book-card').first();
    await openCardMenu(page, pinnedCard);
    assert.match(await page.locator('.popover-menu [data-menu-action="pin"]').textContent(), /取消置顶/);
    await page.locator('.popover-menu [data-menu-action="pin"]').click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.book-card-pin').count(), 0);

    // sort by title
    await page.selectOption('#sortSelect', 'title');
    await page.waitForTimeout(300);
    const shown = await page.locator('.book-title').allTextContents();
    const expected = await page.evaluate((arr) => arr.slice().sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')), shown);
    assert.deepEqual(shown, expected);
    assert.equal(await page.evaluate(() => localStorage.getItem('moyue.sort.v1')), 'title');

    // filter by author
    await page.fill('#shelfSearch', '江屿');
    await page.waitForTimeout(300);
    assert.deepEqual(await page.locator('.book-title').allTextContents(), ['长夜行舟']);
    assert.equal(await page.locator('#gridCount').textContent(), '1 / 6 本');
    assert.equal(await page.locator('#heroSlot').evaluate((el) => el.classList.contains('hidden')), true);
    // empty result
    await page.fill('#shelfSearch', '完全不存在的书');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#emptySearch').evaluate((el) => el.classList.contains('hidden')), false);
    await page.click('#btnClearFilter');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#shelfSearch').inputValue(), '');
    assert.equal(await page.locator('.book-card').count(), 6);
    assert.equal(await page.locator('#heroSlot').evaluate((el) => el.classList.contains('hidden')), false);
    await page.selectOption('#sortSelect', 'recent');
    await page.waitForTimeout(250);
  });

  await step('拖放 TXT 到窗口：覆盖层提示并成功导入', async () => {
    const target = { x: 640, y: 420 };
    const dragData = { items: [{ mimeType: 'text/plain', data: 'x' }], files: [files.dropped], dragOperationsMask: 1 };
    await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x: target.x, y: target.y, data: dragData });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#dropOverlay').evaluate((el) => el.classList.contains('hidden')), false);
    await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', x: target.x, y: target.y, data: dragData });
    await cdp.send('Input.dispatchDragEvent', { type: 'drop', x: target.x, y: target.y, data: dragData });
    await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 7, null, { timeout: 15000 });
    await waitToastsGone(page);
    assert.equal(await page.locator('#dropOverlay').evaluate((el) => el.classList.contains('hidden')), true);
    assert.ok((await page.locator('.book-title').allTextContents()).includes('拖进来的书'));
  });

  await step('移除书籍：保留原始文件，删除应用副本与记录', async () => {
    const card = page.locator('.book-card', { hasText: '无章节散文' }).first();
    await openCardMenu(page, card);
    await page.locator('.popover-menu [data-menu-action="remove"]').click();
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#confirmModal').evaluate((el) => el.classList.contains('hidden')), false);
    assert.ok((await page.locator('#confirmText').textContent()).includes('无章节散文'));
    await page.click('#confirmOk');
    await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 6, null, { timeout: 5000 });
    await page.waitForTimeout(250);
    assert.ok(fs.existsSync(files.noChapters), 'original TXT in user folder must be untouched');
    const lib = await page.evaluate(() => window.api.libraryLoad());
    assert.ok(!lib.books.some((b) => b.title === '无章节散文'));
    assert.equal(lib.books.length, 6);
  });

  await step('清空书架显示空状态，并可重新导入', async () => {
    // remove remaining books one by one
    for (let remaining = 6; remaining >= 1; remaining -= 1) {
      const card = page.locator('.book-card').first();
      await openCardMenu(page, card);
      await page.locator('.popover-menu [data-menu-action="remove"]').click();
      await page.waitForSelector('#confirmModal:not(.hidden)', { timeout: 3000 });
      await page.click('#confirmOk');
      await page.waitForFunction((n) => document.querySelectorAll('.book-card').length === n, remaining - 1, { timeout: 6000 });
      await page.waitForTimeout(150);
    }
    assert.equal(await page.locator('.book-card').count(), 0);
    assert.equal(await page.locator('#emptyState').evaluate((el) => el.classList.contains('hidden')), false);
    assert.equal(await page.locator('#heroSlot').evaluate((el) => el.classList.contains('hidden')), true);
    assert.equal(await page.locator('#shelfSearch').isDisabled(), true);
    assert.equal(await page.evaluate(() => window.api.libraryLoad()).then((l) => l.books.length), 0);
    await waitToastsGone(page);
    // import from empty state
    await stubDialog(app, [files.utf16]);
    await page.click('#emptyState [data-action="import"]');
    await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 1, null, { timeout: 15000 });
    await waitToastsGone(page);
    assert.equal(await page.locator('#emptyState').evaluate((el) => el.classList.contains('hidden')), true);
    assert.equal(await page.locator('.book-title').textContent(), '星河旅馆');
    assert.equal(await page.evaluate(() => window.api.libraryLoad()).then((l) => l.books.length), 1);
  });

  if (process.platform === 'win32') {
    await step('Windows 标题栏：最大化 / 还原按钮与图标状态同步', async () => {
      assert.equal(await page.locator('#winMax').getAttribute('aria-label'), '最大化');
      await page.click('#winMax');
      await page.waitForFunction(() => document.querySelector('#winMax').getAttribute('aria-label') === '还原', null, { timeout: 5000 });
      assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximized()), true);
      await page.click('#winMax');
      await page.waitForFunction(() => document.querySelector('#winMax').getAttribute('aria-label') === '最大化', null, { timeout: 5000 });
      assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximized()), false);
    });
  }

  await step('全流程无控制台错误或未捕获异常', async () => {
    assert.deepEqual(errors, []);
    await app.close();
  });
}

// ===========================================================================
// Part C — EPUB import, covers, TOC, blocks, search, bookmarks, persistence
// ===========================================================================
console.log('\nPart C · EPUB 支持');
const dataC = path.join(TMP, 'dataC');
const epubDir = path.join(__dirname, 'fixtures', 'epub');
const epubFiles = {
  epub3: path.join(epubDir, 'sample-epub3.epub'),
  epub2: path.join(epubDir, 'sample-epub2.epub'),
  long: path.join(epubDir, 'long-epub3.epub'),
  drm: path.join(epubDir, 'drm.epub'),
  fixed: path.join(epubDir, 'fixed-layout.epub'),
};
let savedEpub = null;
let savedEpubBookId = null;
let epubBookIds = {};

{
  let { app, page, cdp, errors } = await launchApp(dataC);
  void cdp;

  await step('EPUB 导入：拒绝 DRM / 固定版式，正常导入 3 本并生成封面与缓存', async () => {
    await stubDialog(app, [epubFiles.drm, epubFiles.fixed]);
    await page.click('.shelf-actions [data-action="import"]');
    await page.waitForFunction(() => {
      const t = document.querySelector('.toast');
      return t && t.textContent.includes('导入失败');
    }, null, { timeout: 15000 });
    const errText = await page.locator('.toast').last().textContent();
    assert.match(errText, /2 个文件导入失败/);
    assert.match(errText, /DRM|加密|固定版式/);
    await waitToastsGone(page, 7000);
    assert.equal(await page.locator('.book-card').count(), 1, 'rejected EPUBs must not enter the shelf');

    await stubDialog(app, [epubFiles.epub3, epubFiles.epub2, epubFiles.long]);
    await page.click('.shelf-actions [data-action="import"]');
    await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 4, null, { timeout: 30000 });
    await waitToastsGone(page, 7000);
    const lib = await page.evaluate(() => window.api.libraryLoad());
    const byTitle = Object.fromEntries(lib.books.map((b) => [b.title, b]));
    for (const [title, hasCover, count] of [['星海拾遗', true, 3], ['旧卷余音', true, 3], ['长夜灯航', false, 3]]) {
      const b = byTitle[title];
      assert.ok(b, `missing imported book ${title}`);
      assert.equal(b.format, 'epub');
      assert.equal(b.hasCover, hasCover);
      assert.equal(b.chapterCount, count);
      assert.ok(b.charCount > 50);
      assert.match(b.storedFile, /\.epub$/);
      epubBookIds[title] = b.id;
      const cacheDir = path.join(dataC, 'library', 'cache', b.id);
      assert.ok(fs.existsSync(path.join(cacheDir, 'book.json')), 'parsed cache should exist');
      assert.ok(fs.existsSync(path.join(dataC, 'library', 'books', b.storedFile)), 'original EPUB copy should exist');
      if (hasCover) assert.ok(fs.existsSync(path.join(cacheDir, `cover.${title === '旧卷余音' ? 'jpg' : 'png'}`)));
    }
    for (const f of [epubFiles.epub3, epubFiles.epub2, epubFiles.long]) {
      assert.ok(fs.existsSync(f), 'source EPUB fixture must stay untouched');
    }
    assert.equal(fs.readdirSync(path.join(dataC, 'library', 'books')).length, 4, 'failed DRM/fixed-layout imports must not leave copies behind');
    assert.equal(fs.readdirSync(path.join(dataC, 'library', 'cache')).length, 3);
  });

  await step('EPUB 书架：封面图片加载、格式标识与无封面回退', async () => {
    await page.waitForFunction(() => {
      const imgs = Array.from(document.querySelectorAll('#bookGrid .cover-image .cover-img'));
      return imgs.length === 2 && imgs.every((img) => img.complete && img.naturalWidth === 120);
    }, null, { timeout: 10000 });
    assert.equal(await page.locator('#bookGrid .book-format-badge.card').count(), 3);
    assert.equal(await page.locator('#bookGrid .book-cover.cover-image').count(), 2);
    const longCard = page.locator('.book-card', { hasText: '长夜灯航' }).first();
    assert.equal(await longCard.locator('.book-cover.cover-image').count(), 0, 'EPUB without cover falls back to procedural cover');
    assert.equal(await longCard.locator('.book-cover').count(), 1);
  });

  await step('EPUB3 阅读：分块排版、内嵌插图加载、目录与编码设置隐藏', async () => {
    await openBookByTitle(page, '星海拾遗');
    let st = await readerState(page);
    assert.equal(st.chapter, '第一章 启航');
    assert.match(st.meta, /^第 1 \/ 3 章/);
    assert.match(st.status, /^1 \/ \d+$/);
    assert.equal(await page.locator('.chapter-content .para').count(), 2);
    assert.equal(await page.locator('.chapter-content script').count(), 0);
    assert.equal(await page.locator('.chapter-content .block-img').count(), 1);
    await page.waitForFunction(() => {
      const img = document.querySelector('.chapter-content .block-img');
      return img && img.complete && img.naturalWidth === 160 && img.naturalHeight === 100;
    }, null, { timeout: 10000 });
    assert.match(await page.locator('.chapter-content .block-img').getAttribute('src'), /^moyue-asset:\/\/asset\//);
    assert.match(await page.locator('.chapter-content').textContent(), /海风从码头吹来/);

    await page.click('#btnOpenToc');
    await page.waitForTimeout(380);
    assert.deepEqual(await page.locator('.toc-item .toc-name').allTextContents(), ['第一章 启航', '第二章 风浪', '第三章 归港']);
    await page.locator('.toc-item').nth(1).click();
    await page.waitForTimeout(550);
    st = await readerState(page);
    assert.equal(st.chapter, '第二章 风浪');
    assert.equal(await page.locator('.chapter-content .block-quote').count(), 1);
    assert.match(await page.locator('.chapter-content .block-quote').textContent(), /别怕/);
    assert.equal(await page.locator('.chapter-content .block-img').count(), 0, 'remote images must be dropped');
    assert.match(await page.locator('.chapter-content').textContent(), /岸上的旧书店/);
    assert.equal(await page.locator('.chapter-content script').count(), 0);

    await page.click('#btnOpenSettings');
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#encodingSection').evaluate((el) => el.classList.contains('hidden')), true);
    await page.click('#btnOpenSettings');
    await page.waitForTimeout(300);
  });

  await step('EPUB 搜索高亮与书签', async () => {
    await openSearchByShortcut(page);
    await page.keyboard.type('灯塔');
    await page.waitForFunction(() => document.querySelectorAll('.search-result').length > 0, null, { timeout: 10000 });
    assert.equal(await page.locator('#searchMeta').textContent(), '共找到 1 处匹配');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(650);
    const st = await readerState(page);
    assert.equal(st.chapter, '第二章 风浪');
    assert.equal(st.currentMarks, 1);
    const visible = await page.evaluate(() => {
      const m = document.querySelector('mark.current');
      if (!m) return false;
      const r = m.getBoundingClientRect();
      const vp = document.querySelector('#pageViewport').getBoundingClientRect();
      return r.left >= vp.left - 2 && r.right <= vp.right + 2 && r.top >= vp.top - 2 && r.bottom <= vp.bottom + 2;
    });
    assert.equal(visible, true);
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('#bmLabel').textContent(), '已加书签');
    assert.equal(await page.locator('#bmCount').textContent(), '1');
    savedEpubBookId = epubBookIds['星海拾遗'];
  });

  await step('EPUB 长篇：分页、滚轮与方向键翻页、搜索跳页、滚动模式', async () => {
    await page.click('#btnBackShelf');
    await waitShelf(page);
    await openBookByTitle(page, '长夜灯航');
    let st = await readerState(page);
    assert.equal(st.chapter, '第一章 夜航');
    assert.match(st.status, /^1 \/ \d+$/);
    const totalPages = Number(st.status.split('/')[1].trim());
    assert.ok(totalPages >= 2, `long EPUB chapter should paginate, got ${totalPages}`);
    const box = await page.locator('#pageViewport').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(550);
    assert.equal((await readerState(page)).status, `2 / ${totalPages}`);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(500);
    assert.equal((await readerState(page)).status, `1 / ${totalPages}`);
    await page.keyboard.press('End');
    await page.waitForTimeout(400);
    assert.equal((await readerState(page)).status, `${totalPages} / ${totalPages}`);
    await page.keyboard.press('Home');
    await page.waitForTimeout(400);
    assert.equal((await readerState(page)).status, `1 / ${totalPages}`);

    // Toggle scroll mode and back.
    await page.click('#btnOpenSettings');
    await page.waitForTimeout(320);
    await page.click('#modeSeg [data-mode="scroll"]');
    await page.waitForTimeout(500);
    assert.equal((await readerState(page)).mode, 'scroll');
    await page.click('#btnOpenSettings');
    await page.waitForTimeout(350);
    const sbox = await page.locator('#scrollViewport').boundingBox();
    await page.mouse.move(sbox.x + sbox.width / 2, sbox.y + sbox.height / 2);
    await page.mouse.wheel(0, 160);
    await page.waitForTimeout(450);
    assert.ok((await readerState(page)).scrollTop > 40, 'scroll mode should scroll EPUB blocks');
    await page.click('#btnOpenSettings');
    await page.waitForTimeout(320);
    await page.click('#modeSeg [data-mode="paged"]');
    await page.waitForTimeout(500);
    assert.equal((await readerState(page)).mode, 'paged');

    await openSearchByShortcut(page);
    await page.keyboard.type('第七码头');
    await page.waitForFunction(() => document.querySelectorAll('.search-result').length > 0, null, { timeout: 15000 });
    assert.equal(await page.locator('#searchMeta').textContent(), '共找到 1 处匹配');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(700);
    st = await readerState(page);
    assert.equal(st.chapter, '第二章 灯影');
    assert.equal(st.currentMarks, 1);
    assert.notEqual(st.status, `1 / ${st.status.split('/')[1].trim()}`, 'jump should land on the page containing the hit');
    const hitVisible = await page.evaluate(() => {
      const m = document.querySelector('mark.current');
      if (!m) return false;
      const r = m.getBoundingClientRect();
      const vp = document.querySelector('#pageViewport').getBoundingClientRect();
      return r.left >= vp.left - 2 && r.right <= vp.right + 2 && r.top >= vp.top - 2 && r.bottom <= vp.bottom + 2;
    });
    assert.equal(hitVisible, true);
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(260);
    assert.equal(await page.locator('#bmCount').textContent(), '1');
    savedEpub = { chapter: st.chapter, status: st.status, meta: st.meta };
  });

  await step('EPUB 重启持久化与移除清理缓存', async () => {
    assert.deepEqual(errors, []);
    await page.click('#btnBackShelf');
    await waitShelf(page);
    await app.close();
    void page;

    // Simulate a missing cache: the EPUB should be reparsed transparently on open.
    const longId = epubBookIds['长夜灯航'];
    fs.rmSync(path.join(dataC, 'library', 'cache', longId), { recursive: true, force: true });

    ({ app, page, cdp, errors } = await launchApp(dataC));
    void cdp;
    assert.equal(await page.locator('.book-card').count(), 4);
    await openBookByTitle(page, '长夜灯航');
    const st = await readerState(page);
    assert.equal(st.chapter, savedEpub.chapter);
    assert.equal(st.status, savedEpub.status);
    assert.equal(st.meta, savedEpub.meta);
    assert.ok(fs.existsSync(path.join(dataC, 'library', 'cache', longId, 'book.json')), 'missing EPUB cache should be rebuilt on open');
    assert.equal(await page.locator('#bmCount').textContent(), '1');
    await page.click('#btnBackShelf');
    await waitShelf(page);

    // Open the EPUB3 book again to verify its bookmark survived too.
    await openBookByTitle(page, '星海拾遗');
    assert.equal(await page.locator('#bmCount').textContent(), '1');
    await page.click('#btnBackShelf');
    await waitShelf(page);

    const card = page.locator('.book-card', { hasText: '星海拾遗' }).first();
    await openCardMenu(page, card);
    await page.locator('.popover-menu [data-menu-action="remove"]').click();
    await page.waitForSelector('#confirmModal:not(.hidden)', { timeout: 4000 });
    await page.click('#confirmOk');
    await page.waitForFunction(() => document.querySelectorAll('.book-card').length === 3, null, { timeout: 6000 });
    await page.waitForTimeout(350);
    assert.equal(fs.existsSync(epubFiles.epub3), true, 'original EPUB fixture must stay untouched');
    const lib = await page.evaluate(() => window.api.libraryLoad());
    assert.equal(lib.books.some((b) => b.title === '星海拾遗'), false);
    assert.equal(fs.existsSync(path.join(dataC, 'library', 'cache', savedEpubBookId)), false, 'EPUB cache should be removed');
    assert.deepEqual(errors, []);
    await app.close();
  });
}

// ---------------------------------------------------------------------------
// Cleanup & summary
// ---------------------------------------------------------------------------
await closeAllApps();
if (!process.env.MOYUE_KEEP_TMP) {
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
} else {
  console.log(`\nKept temp dir: ${TMP}`);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  for (const f of failures) console.error(`\n--- ${f.name} ---\n${f.err.stack || f.err.message}`);
  process.exitCode = 1;
}
