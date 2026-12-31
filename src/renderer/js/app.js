import { $, $$, clamp, escapeHtml, formatCount, icon } from './util.js';
import { decodeBook, encodingLabel, toUint8Array } from './encoding.js';
import { locateFraction, parseNovel } from './parser.js';
import { coverMarkup } from './covers.js';
import { normalizeSettings } from './config.js';
import { createReader } from './reader.js';

const SETTINGS_KEY = 'moyue.settings.v1';
const SORT_KEY = 'moyue.sort.v1';

const READING_QUOTES = [
  { text: '读书的意义，大概就是用生活所感去读书，用读书所得去生活。', from: '— 杨绛' },
  { text: '书籍是在时代的波涛中航行的思想之船，它小心翼翼地把珍贵的货物运送给一代又一代。', from: '— 培根' },
  { text: '我扑在书籍上，像饥饿的人扑在面包上一样。', from: '— 高尔基' },
  { text: '纸上得来终觉浅，绝知此事要躬行。', from: '— 陆游' },
  { text: '阅读，是一座随身携带的避难所。', from: '— 毛姆' },
  { text: '吹灭读书灯，一身都是月。', from: '— 今日阅读签' },
  { text: '好书如挚友，情谊永不渝。', from: '— 今日阅读签' },
];

const state = {
  books: [],
  settings: normalizeSettings({}),
  sort: 'recent',
  query: '',
  view: 'shelf',
  currentBookId: null,
  opening: false,
  openToken: 0,
  importing: false,
  shelfScrollTop: 0,
  menuBookId: null,
  confirmBookId: null,
  info: null,
};

let reader = null;
let currentRawBytes = null;
// Remembers the precise position across consecutive encoding switches, so that
// switching GBK → Big5 (garbled, fewer pages) → 自动 lands on the exact page.
let encodingAnchor = null;

const els = {
  titlebar: $('#titlebar'),
  brandHome: $('#brandHome'),
  btnBackShelf: $('#btnBackShelf'),
  crumbBook: $('#crumbBook'),
  crumbChapter: $('#crumbChapter'),
  winMin: $('#winMin'),
  winMax: $('#winMax'),
  winClose: $('#winClose'),

  shelfView: $('#shelfView'),
  shelfScroll: $('#shelfScroll'),
  shelfStats: $('#shelfStats'),
  shelfSearch: $('#shelfSearch'),
  shelfSearchClear: $('#shelfSearchClear'),
  sortSelect: $('#sortSelect'),
  heroSlot: $('#heroSlot'),
  librarySection: $('#librarySection'),
  libraryHead: $('#libraryHead'),
  gridCount: $('#gridCount'),
  bookGrid: $('#bookGrid'),
  emptyState: $('#emptyState'),
  emptySearch: $('#emptySearch'),
  btnClearFilter: $('#btnClearFilter'),
  footVersion: $('#footVersion'),

  readerView: $('#readerView'),
  readerLoading: $('#readerLoading'),

  popoverRoot: $('#popoverRoot'),
  confirmModal: $('#confirmModal'),
  confirmText: $('#confirmText'),
  confirmCancel: $('#confirmCancel'),
  confirmOk: $('#confirmOk'),
  dropOverlay: $('#dropOverlay'),
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
function shorten(text, max = 24) {
  const chars = Array.from(String(text ?? ''));
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('');
}

function friendlyError(err) {
  const msg = String(err?.message || err || '未知错误');
  if (/ENOENT|no such file/i.test(msg)) return '找不到存储的图书文件';
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '');
}

function toast(message, type = 'info', duration = 2600) {
  const root = $('#toastRoot');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  const iconName = type === 'error' ? 'alert' : type === 'success' ? 'check' : 'info';
  node.innerHTML = `<span class="toast-ico">${icon(iconName, 16)}</span><span class="toast-msg">${escapeHtml(message)}</span>`;
  root.appendChild(node);
  while (root.children.length > 3) root.firstElementChild.remove();
  setTimeout(() => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 240);
  }, duration);
}

function progressInfo(book) {
  const progress = book?.progress && typeof book.progress === 'object' ? book.progress : null;
  const pct = progress ? clamp(Math.round(Number(progress.percent) || 0), 0, 100) : 0;
  const hasProgress = Boolean(progress) && Boolean(book.lastReadAt || pct > 0);
  return { progress, pct, hasProgress, finished: hasProgress && pct >= 100 };
}

// ---------------------------------------------------------------------------
// Reader hooks
// ---------------------------------------------------------------------------
function updateBook(id, patch) {
  const book = state.books.find((b) => b.id === id);
  if (book) Object.assign(book, patch);
  return window.api.updateBook(id, patch).catch((err) => {
    toast(`保存失败：${friendlyError(err)}`, 'error');
    return null;
  });
}

function updateSettings(patch) {
  state.settings = normalizeSettings({ ...state.settings, ...patch });
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch (_) { /* ignore */ }
  document.body.dataset.theme = state.settings.theme;
  reader.applySettings(state.settings);
  return state.settings;
}

async function changeEncoding(choice) {
  if (!reader.isOpen()) return;
  const book = state.books.find((b) => b.id === state.currentBookId);
  if (!book || book.format === 'epub' || !currentRawBytes) return;
  const anchored = encodingAnchor && encodingAnchor.key === reader.getPositionKey();
  const fraction = anchored ? encodingAnchor.fraction : reader.getPositionFraction();
  reader.setLoading(true, '正在重新解析文本…');
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  try {
    const { text, encoding } = decodeBook(currentRawBytes, choice);
    const novel = parseNovel(text, book.fileName || `${book.title}.txt`);
    if (!novel.totalChars) throw new Error('按所选编码解析后没有可阅读的文字内容');
    const patch = {
      encoding,
      encodingAuto: choice === 'auto',
      charCount: novel.totalChars,
      chapterCount: novel.chapters.length,
    };
    Object.assign(book, patch);
    try {
      await window.api.updateBook(book.id, patch);
    } catch (err) {
      toast(`保存编码设置失败：${friendlyError(err)}`, 'error');
    }
    const start = locateFraction(novel, fraction);
    reader.replaceNovel({ novel, start });
    encodingAnchor = { fraction, key: reader.getPositionKey() };
    reader.setLoading(false);
    toast(choice === 'auto' ? `已自动识别为 ${encodingLabel(encoding)}` : `已切换为 ${encodingLabel(encoding)}`, 'success');
  } catch (err) {
    reader.setLoading(false);
    reader.syncEncodingControls();
    toast(`编码切换失败：${friendlyError(err)}`, 'error', 3800);
  }
}

// ---------------------------------------------------------------------------
// Shelves
// ---------------------------------------------------------------------------
function pickHeroBook() {
  const withRead = state.books.filter((b) => b.lastReadAt).sort((a, b) => (b.lastReadAt || 0) - (a.lastReadAt || 0));
  if (withRead.length) return withRead[0];
  const pinned = state.books.find((b) => b.pinned);
  if (pinned) return pinned;
  return state.books.slice().sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))[0] || null;
}

function heroMarkup(book) {
  const { progress, pct, hasProgress, finished } = progressInfo(book);
  const title = book.title || '未命名';
  const totalChapters = Number(book.chapterCount) || 1;
  const quote = READING_QUOTES[Math.floor(Date.now() / 86400000) % READING_QUOTES.length];

  let statusLine;
  if (finished) statusLine = '已读完 · 好书值得再读一遍';
  else if (hasProgress) {
    statusLine = pct > 0
      ? `已读至 ${progress.chapterTitle || '正文'} · ${pct}%`
      : `刚刚翻开 · ${progress.chapterTitle || '第一章'}`;
  } else {
    statusLine = `尚未开始 · 共 ${totalChapters} 章`;
  }

  const primaryAction = finished ? 'hero-restart' : 'hero-open';
  const primaryLabel = finished ? '再读一遍' : hasProgress ? '继续阅读' : '开始阅读';
  const showRestart = hasProgress && !finished && pct > 0;

  return `
    <div class="hero-card">
      <div class="hero-cover">${coverMarkup(book)}</div>
      <div class="hero-info">
        <div class="hero-eyebrow"><span class="hero-pulse"></span>${hasProgress ? '继续阅读 · KEEP READING' : '新书在架 · START READING'}</div>
        <h2 class="hero-title" title="${escapeHtml(title)}">${escapeHtml(title)}</h2>
        <p class="hero-byline"><span>${escapeHtml(book.author || '佚名')} 著</span><i>·</i><span>${totalChapters} 章</span><i>·</i><span>${formatCount(book.charCount)}</span>${book.format === 'epub' ? '<span class="book-format-badge">EPUB</span>' : ''}</p>
        <p class="hero-progress-text">${escapeHtml(statusLine)}</p>
        <div class="hero-progress"><span style="width:${finished ? 100 : pct}%"></span></div>
        <div class="hero-actions">
          <button class="btn btn-hero" type="button" data-action="${primaryAction}" data-id="${escapeHtml(book.id)}">
            ${icon('book-open', 17)}<span>${primaryLabel}</span>${icon('arrow-right', 15)}
          </button>
          ${showRestart ? `<button class="btn btn-hero-ghost" type="button" data-action="hero-restart" data-id="${escapeHtml(book.id)}">从头开始</button>` : ''}
        </div>
      </div>
      <aside class="hero-quote">
        <div class="quote-mark" aria-hidden="true">“</div>
        <p class="quote-text">${escapeHtml(quote.text)}</p>
        <p class="quote-from">${escapeHtml(quote.from)}</p>
      </aside>
    </div>`;
}

function bookCardMarkup(book) {
  const { pct, hasProgress, finished } = progressInfo(book);
  const pctText = finished ? '读完' : hasProgress ? `${pct}%` : '未读';
  const pctClass = finished ? 'done' : hasProgress ? '' : 'unread';
  const cta = finished ? '再读一遍' : hasProgress ? '继续阅读' : '开始阅读';
  const title = escapeHtml(book.title || '未命名');
  return `
    <article class="book-card${finished ? ' is-done' : ''}" data-id="${escapeHtml(book.id)}">
      <div class="book-cover-wrap">
        <button class="cover-btn" type="button" data-action="open" data-id="${escapeHtml(book.id)}" aria-label="${cta}《${title}》">
          ${coverMarkup(book)}
          <span class="cover-hover"><span class="cover-cta">${cta}${icon('arrow-right', 14)}</span></span>
        </button>
        <div class="book-card-actions">
          <button class="card-menu-btn" type="button" data-action="menu" data-id="${escapeHtml(book.id)}" aria-label="《${title}》更多操作" aria-haspopup="menu">
            ${icon('more', 18)}
          </button>
        </div>
        ${book.pinned ? `<span class="book-card-pin">${icon('pin-filled', 11)}置顶</span>` : ''}
      </div>
      <div class="book-info">
        <div class="book-title-row">
          <h3 class="book-title" title="${title}">${title}</h3>
          <span class="book-pct ${pctClass}">${pctText}</span>
        </div>
        <p class="book-author" title="${escapeHtml(book.author || '佚名')}">${escapeHtml(book.author || '佚名')}</p>
        ${book.format === 'epub' ? '<span class="book-format-badge card">EPUB</span>' : ''}
        <div class="book-progress"><span style="width:${finished ? 100 : pct}%"></span></div>
      </div>
    </article>`;
}

function getVisibleBooks() {
  let list = state.books.slice();
  const q = state.query.trim().toLowerCase();
  if (q) {
    list = list.filter((b) => String(b.title || '').toLowerCase().includes(q)
      || String(b.author || '').toLowerCase().includes(q));
  }
  list.sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff) return pinDiff;
    if (state.sort === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hans-CN');
    if (state.sort === 'added') return (b.addedAt || 0) - (a.addedAt || 0);
    return (b.lastReadAt || 0) - (a.lastReadAt || 0) || (b.addedAt || 0) - (a.addedAt || 0);
  });
  return list;
}

function updateShelfSearchClear() {
  els.shelfSearchClear.classList.toggle('hidden', !els.shelfSearch.value);
}

function renderLibrary() {
  const all = state.books;
  const totalChars = all.reduce((sum, b) => sum + (Number(b.charCount) || 0), 0);
  els.shelfStats.textContent = all.length
    ? `共 ${all.length} 本藏书 · 累计 ${formatCount(totalChars)}`
    : '等待第一本书的到来';
  els.shelfSearch.disabled = all.length === 0;
  els.sortSelect.disabled = all.length === 0;
  els.sortSelect.value = state.sort;
  updateShelfSearchClear();

  const filtering = Boolean(state.query.trim());
  const heroBook = all.length && !filtering ? pickHeroBook() : null;
  if (heroBook) {
    els.heroSlot.innerHTML = heroMarkup(heroBook);
    els.heroSlot.classList.remove('hidden');
  } else {
    els.heroSlot.innerHTML = '';
    els.heroSlot.classList.add('hidden');
  }

  const visible = getVisibleBooks();
  const noBooks = all.length === 0;
  els.librarySection.classList.toggle('is-empty', noBooks);
  els.emptyState.classList.toggle('hidden', !noBooks);
  els.emptySearch.classList.toggle('hidden', !(all.length > 0 && filtering && visible.length === 0));
  els.libraryHead.classList.toggle('hidden', noBooks);
  els.bookGrid.classList.toggle('hidden', noBooks || visible.length === 0);

  if (noBooks) {
    els.gridCount.textContent = '';
    els.bookGrid.innerHTML = '';
    return;
  }
  els.gridCount.textContent = filtering ? `${visible.length} / ${all.length} 本` : `共 ${all.length} 本`;
  els.bookGrid.innerHTML = visible.map(bookCardMarkup).join('');
  if (state.menuBookId) {
    const card = els.bookGrid.querySelector(`.book-card[data-id="${state.menuBookId}"]`);
    card?.classList.add('menu-open');
  }
}

// ---------------------------------------------------------------------------
// Popover menu & confirm dialog
// ---------------------------------------------------------------------------
function closePopover() {
  if (!state.menuBookId && !els.popoverRoot.firstElementChild) return;
  const prevId = state.menuBookId;
  state.menuBookId = null;
  els.popoverRoot.innerHTML = '';
  if (prevId) {
    const card = els.bookGrid.querySelector(`.book-card[data-id="${prevId}"]`);
    card?.classList.remove('menu-open');
  }
}

function openPopover(bookId, anchor) {
  if (state.menuBookId === bookId) {
    closePopover();
    return;
  }
  closePopover();
  const book = state.books.find((b) => b.id === bookId);
  if (!book) return;
  const { hasProgress, finished } = progressInfo(book);
  const openLabel = finished ? '再读一遍' : hasProgress ? '继续阅读' : '开始阅读';

  els.popoverRoot.innerHTML = `
    <div class="popover-menu" role="menu" aria-label="图书操作">
      <button class="popover-item" type="button" role="menuitem" data-menu-action="open">${icon(finished ? 'reset' : 'book-open', 16)}<span>${openLabel}</span></button>
      ${hasProgress && !finished ? `<button class="popover-item" type="button" role="menuitem" data-menu-action="restart">${icon('reset', 16)}<span>从头开始</span></button>` : ''}
      <button class="popover-item" type="button" role="menuitem" data-menu-action="pin">${icon(book.pinned ? 'pin-filled' : 'pin', 16)}<span>${book.pinned ? '取消置顶' : '置顶这本书'}</span></button>
      <button class="popover-item" type="button" role="menuitem" data-menu-action="reveal">${icon('folder', 16)}<span>打开文件位置</span></button>
      <div class="popover-sep" role="separator"></div>
      <button class="popover-item danger" type="button" role="menuitem" data-menu-action="remove">${icon('trash', 16)}<span>从书架移除</span></button>
    </div>`;

  const menu = els.popoverRoot.firstElementChild;
  const rect = anchor.getBoundingClientRect();
  const menuW = menu.offsetWidth || 190;
  const menuH = menu.offsetHeight || 210;
  let left = rect.right - menuW;
  left = clamp(left, 10, window.innerWidth - menuW - 10);
  let top = rect.bottom + 8;
  if (top + menuH > window.innerHeight - 10) top = rect.top - menuH - 8;
  top = clamp(top, 48, window.innerHeight - menuH - 10);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  state.menuBookId = bookId;
  anchor.closest('.book-card')?.classList.add('menu-open');
}

function handleMenuAction(action) {
  const book = state.books.find((b) => b.id === state.menuBookId);
  closePopover();
  if (!book) return;
  if (action === 'open') {
    const { finished } = progressInfo(book);
    openBook(book.id, { restart: finished });
  } else if (action === 'restart') {
    openBook(book.id, { restart: true });
  } else if (action === 'pin') {
    const pinned = !book.pinned;
    book.pinned = pinned;
    window.api.updateBook(book.id, { pinned }).catch((err) => toast(`保存失败：${friendlyError(err)}`, 'error'));
    renderLibrary();
    toast(pinned ? `已置顶《${shorten(book.title, 20)}》` : `已取消置顶《${shorten(book.title, 20)}》`, 'info');
  } else if (action === 'reveal') {
    window.api.revealBook(book.id).then((ok) => {
      if (!ok) toast('找不到这本书的存储文件', 'error');
    }).catch(() => toast('无法打开文件位置', 'error'));
  } else if (action === 'remove') {
    openConfirmRemove(book);
  }
}

function openConfirmRemove(book) {
  state.confirmBookId = book.id;
  els.confirmText.innerHTML = `<strong>《${escapeHtml(book.title)}》</strong><br>阅读进度与书签会一并删除，<br>你电脑里的原始 TXT 文件不会受到影响。`;
  els.confirmOk.disabled = false;
  els.confirmOk.textContent = '移除';
  els.confirmModal.classList.remove('hidden');
  requestAnimationFrame(() => els.confirmCancel.focus());
}

function closeConfirm() {
  if (!state.confirmBookId) return;
  state.confirmBookId = null;
  els.confirmModal.classList.add('hidden');
}

async function confirmRemove() {
  const id = state.confirmBookId;
  if (!id || els.confirmOk.disabled) return;
  const book = state.books.find((b) => b.id === id);
  if (!book) { closeConfirm(); return; }
  els.confirmOk.disabled = true;
  els.confirmOk.textContent = '正在移除…';
  try {
    await window.api.removeBook(id);
    state.books = state.books.filter((b) => b.id !== id);
    closeConfirm();
    renderLibrary();
    toast(`已移除《${shorten(book.title, 22)}》`, 'info');
  } catch (err) {
    els.confirmOk.disabled = false;
    els.confirmOk.textContent = '移除';
    toast(`移除失败：${friendlyError(err)}`, 'error');
  }
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------
function setImporting(flag) {
  state.importing = flag;
  $$('[data-action="import"]').forEach((btn) => {
    const label = btn.querySelector('.btn-label');
    if (label && !btn.dataset.label) btn.dataset.label = label.textContent;
    btn.disabled = flag;
    btn.classList.toggle('is-loading', flag);
    if (label) label.textContent = flag ? '正在导入…' : (btn.dataset.label || '导入 TXT / EPUB');
  });
}

function payloadFormat(file) {
  if (!file) return null;
  if (file.format === 'epub' || file.format === 'txt') return file.format;
  const name = String(file.name || file.path || '');
  if (/\.epub$/i.test(name)) return 'epub';
  if (/\.txt$/i.test(name)) return 'txt';
  return null;
}

async function importPayloads(payloads) {
  if (state.importing) return;
  const list = (payloads || []).filter((p) => p && p.path && payloadFormat(p));
  if (!list.length) {
    toast('请选择 .txt 或 .epub 格式的小说', 'error');
    return;
  }
  setImporting(true);
  const imported = [];
  const errors = [];
  for (const file of list) {
    const format = payloadFormat(file);
    const fileName = file.name || file.path.split(/[\\/]/).pop() || (format === 'epub' ? '未命名.epub' : '未命名.txt');
    try {
      if (format === 'epub') {
        const record = await window.api.addBook({
          sourcePath: file.path,
          format: 'epub',
          fileName,
          size: file.size,
        });
        state.books.unshift(record);
        imported.push(record);
        continue;
      }
      const bytes = toUint8Array(file.data);
      if (!bytes.length) throw new Error('文件是空的');
      const { text, encoding } = decodeBook(bytes, 'auto');
      const novel = parseNovel(text, fileName);
      if (!novel.totalChars) throw new Error('没有可阅读的文字内容');
      const record = await window.api.addBook({
        sourcePath: file.path,
        format: 'txt',
        fileName,
        title: novel.title,
        author: novel.author,
        charCount: novel.totalChars,
        chapterCount: novel.chapters.length,
        encoding,
        encodingAuto: true,
        size: file.size,
      });
      state.books.unshift(record);
      imported.push(record);
    } catch (err) {
      errors.push({ name: fileName, message: friendlyError(err) });
    }
  }
  setImporting(false);

  if (imported.length) {
    state.query = '';
    els.shelfSearch.value = '';
    updateShelfSearchClear();
    renderLibrary();
    if (state.view === 'shelf') els.shelfScroll.scrollTo({ top: 0, behavior: 'smooth' });
    toast(imported.length === 1
      ? `已导入《${shorten(imported[0].title, 24)}》`
      : `已导入 ${imported.length} 本书`, 'success');
  }
  if (errors.length) {
    const first = errors[0];
    toast(errors.length === 1
      ? `导入失败：${first.name} — ${first.message}`
      : `${errors.length} 个文件导入失败，例如：${first.name} — ${first.message}`, 'error', 4400);
  }
}

async function pickAndImport() {
  if (state.importing || state.opening) return;
  try {
    const files = await window.api.openBookDialog();
    if (files && files.length) await importPayloads(files);
  } catch (err) {
    toast(`打开文件选择框失败：${friendlyError(err)}`, 'error');
  }
}

function initDrop() {
  let depth = 0;
  const hasFiles = (e) => Boolean(e.dataTransfer) && Array.from(e.dataTransfer.types || []).includes('Files');
  const show = (on) => els.dropOverlay.classList.toggle('hidden', !on);

  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth += 1;
    if (!state.opening) show(true);
  });
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = state.importing ? 'none' : 'copy';
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) show(false);
  });
  window.addEventListener('dragend', () => { depth = 0; show(false); });
  window.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    show(false);
    if (state.opening) {
      toast('正在打开书籍，请稍后再拖入文件', 'info');
      return;
    }
    const files = Array.from(e.dataTransfer.files || []);
    const paths = files.map((f) => window.api.getPathForFile(f)).filter(Boolean);
    const bookPaths = paths.filter((p) => /\.(txt|epub)$/i.test(p));
    if (!bookPaths.length) {
      if (paths.length) toast('只支持导入 .txt / .epub 格式的小说', 'error');
      return;
    }
    if (state.importing) {
      toast('正在导入中，请稍候…', 'info');
      return;
    }
    try {
      const payloads = await window.api.readFiles(bookPaths);
      await importPayloads(payloads);
    } catch (err) {
      toast(`读取拖入的文件失败：${friendlyError(err)}`, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
// Opening / closing books
// ---------------------------------------------------------------------------
function setView(view) {
  state.view = view;
  const isReader = view === 'reader';
  document.body.classList.toggle('mode-reader', isReader);
  document.body.classList.toggle('mode-shelf', !isReader);
  els.shelfView.classList.toggle('active', !isReader);
  els.readerView.classList.toggle('active', isReader);
  els.shelfView.setAttribute('aria-hidden', String(isReader));
  els.readerView.setAttribute('aria-hidden', String(!isReader));
}

async function openBook(id, { restart = false } = {}) {
  const book = state.books.find((b) => b.id === id);
  if (!book || state.opening) return;
  closePopover();
  closeConfirm();
  encodingAnchor = null;
  state.shelfScrollTop = els.shelfScroll.scrollTop;
  state.opening = true;
  const token = ++state.openToken;

  document.body.dataset.theme = state.settings.theme;
  els.crumbBook.textContent = book.title || '未命名';
  els.crumbChapter.textContent = '正在打开…';
  reader.close();
  setView('reader');
  reader.setLoading(true, `正在翻开《${shorten(book.title, 16)}》…`);

  try {
    const res = await window.api.readBook(id);
    if (token !== state.openToken) return;
    let novel;
    const patch = {};
    if (res.format === 'epub' || book.format === 'epub') {
      if (!res.document || !Array.isArray(res.document.chapters) || !res.document.chapters.length) {
        throw new Error('EPUB 中没有可阅读的正文内容');
      }
      currentRawBytes = null;
      novel = res.document;
      if (novel.chapters.length !== book.chapterCount) patch.chapterCount = novel.chapters.length;
      if (novel.totalChars !== book.charCount) patch.charCount = novel.totalChars;
    } else {
      const bytes = toUint8Array(res.data);
      if (!bytes.length) throw new Error('文件内容为空');
      const choice = book.encodingAuto === false ? book.encoding : 'auto';
      const { text, encoding } = decodeBook(bytes, choice);
      novel = parseNovel(text, book.fileName || `${book.title}.txt`);
      if (!novel.totalChars) throw new Error('没有可阅读的文字内容');
      currentRawBytes = bytes;
      if (encoding !== book.encoding) patch.encoding = encoding;
      if (novel.chapters.length !== book.chapterCount) patch.chapterCount = novel.chapters.length;
      if (novel.totalChars !== book.charCount) patch.charCount = novel.totalChars;
    }
    if (Object.keys(patch).length) {
      Object.assign(book, patch);
      window.api.updateBook(id, patch).catch(() => {});
    }
    if (token !== state.openToken) return;

    reader.open({
      book,
      novel,
      startProgress: restart ? null : (book.progress || null),
    });
    reader.setLoading(false);
    state.currentBookId = id;
    state.opening = false;
  } catch (err) {
    if (token !== state.openToken) return;
    state.opening = false;
    state.currentBookId = null;
    reader.setLoading(false);
    reader.close();
    setView('shelf');
    renderLibrary();
    requestAnimationFrame(() => { els.shelfScroll.scrollTop = state.shelfScrollTop; });
    toast(`无法打开《${shorten(book.title, 20)}》：${friendlyError(err)}`, 'error', 4400);
  }
}

function closeReader() {
  if (state.view !== 'reader') return;
  state.openToken += 1;
  state.opening = false;
  currentRawBytes = null;
  encodingAnchor = null;
  reader.setLoading(false);
  reader.close();
  state.currentBookId = null;
  setView('shelf');
  renderLibrary();
  requestAnimationFrame(() => { els.shelfScroll.scrollTop = state.shelfScrollTop; });
}

// ---------------------------------------------------------------------------
// Event bindings
// ---------------------------------------------------------------------------
function setMaxIcon(isMaximized) {
  els.winMax.innerHTML = icon(isMaximized ? 'restore' : 'maximize', 15);
  els.winMax.title = isMaximized ? '还原' : '最大化';
  els.winMax.setAttribute('aria-label', isMaximized ? '还原' : '最大化');
}

function bindTitlebar() {
  els.winMin.addEventListener('click', () => window.api.winMinimize());
  els.winMax.addEventListener('click', async () => {
    try {
      const isMax = await window.api.winToggleMaximize();
      setMaxIcon(isMax);
    } catch (_) { /* ignore */ }
  });
  els.winClose.addEventListener('click', () => window.api.winClose());
  window.api.onMaximizeChange(setMaxIcon);
  window.api.winIsMaximized().then(setMaxIcon).catch(() => {});
  els.btnBackShelf.addEventListener('click', () => closeReader());
  els.brandHome.addEventListener('click', () => {
    if (state.view === 'shelf') els.shelfScroll.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

function bindShelf() {
  els.shelfScroll.addEventListener('scroll', () => { if (state.menuBookId) closePopover(); }, { passive: true });
  els.shelfSearch.addEventListener('input', () => {
    state.query = els.shelfSearch.value;
    updateShelfSearchClear();
    closePopover();
    renderLibrary();
  });
  els.shelfSearchClear.addEventListener('click', () => {
    els.shelfSearch.value = '';
    state.query = '';
    updateShelfSearchClear();
    closePopover();
    renderLibrary();
    els.shelfSearch.focus();
  });
  els.sortSelect.addEventListener('change', () => {
    state.sort = els.sortSelect.value;
    try { localStorage.setItem(SORT_KEY, state.sort); } catch (_) { /* ignore */ }
    closePopover();
    renderLibrary();
  });
  els.btnClearFilter.addEventListener('click', () => {
    els.shelfSearch.value = '';
    state.query = '';
    updateShelfSearchClear();
    renderLibrary();
    els.shelfSearch.focus();
  });

  $$('[data-action="import"]').forEach((btn) => {
    btn.addEventListener('click', pickAndImport);
  });

  els.heroSlot.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-action]') : null;
    if (!btn) return;
    const id = btn.dataset.id;
    if (!id) return;
    if (btn.dataset.action === 'hero-open') openBook(id);
    else if (btn.dataset.action === 'hero-restart') openBook(id, { restart: true });
  });

  els.bookGrid.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const menuBtn = target.closest('[data-action="menu"]');
    if (menuBtn) {
      e.stopPropagation();
      openPopover(menuBtn.dataset.id, menuBtn);
      return;
    }
    const card = target.closest('.book-card');
    if (!card) return;
    const book = state.books.find((b) => b.id === card.dataset.id);
    if (!book) return;
    const { finished } = progressInfo(book);
    openBook(book.id, { restart: finished });
  });

  els.popoverRoot.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-menu-action]') : null;
    if (!btn) return;
    handleMenuAction(btn.dataset.menuAction);
  });

  document.addEventListener('pointerdown', (e) => {
    if (!state.menuBookId) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target && (target.closest('.popover-menu') || target.closest('.card-menu-btn'))) return;
    closePopover();
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (state.confirmBookId && e.target === els.confirmModal) closeConfirm();
  });
  window.addEventListener('resize', () => { if (state.menuBookId) closePopover(); });
  window.addEventListener('blur', () => { if (state.menuBookId) closePopover(); });

  els.confirmCancel.addEventListener('click', closeConfirm);
  els.confirmOk.addEventListener('click', confirmRemove);
  els.confirmModal.addEventListener('click', (e) => {
    if (e.target === els.confirmModal) closeConfirm();
  });
}

function bindGlobalKeys() {
  window.addEventListener('keydown', (e) => {
    if (state.view === 'reader') return; // reader handles its own keyboard shortcuts
    const key = e.key;

    if (state.confirmBookId) {
      if (key === 'Escape') {
        e.preventDefault();
        closeConfirm();
      }
      return;
    }
    if (key === 'Escape') {
      if (state.menuBookId) {
        closePopover();
        e.preventDefault();
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'o') {
      e.preventDefault();
      pickAndImport();
      return;
    }
    const target = e.target instanceof Element ? e.target : null;
    const inField = target && target.closest('input, textarea, select, [contenteditable="true"]');
    if (inField) {
      if (key === 'Escape' && target === els.shelfSearch && state.query) {
        els.shelfSearch.value = '';
        state.query = '';
        updateShelfSearchClear();
        renderLibrary();
      }
      return;
    }
    if (key === '/') {
      e.preventDefault();
      if (!els.shelfSearch.disabled) {
        els.shelfSearch.focus();
        els.shelfSearch.select();
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    return normalizeSettings(raw || {});
  } catch (_) {
    return normalizeSettings({});
  }
}

async function init() {
  state.settings = loadSettings();
  try {
    const savedSort = localStorage.getItem(SORT_KEY);
    if (['recent', 'added', 'title'].includes(savedSort)) state.sort = savedSort;
  } catch (_) { /* ignore */ }
  document.body.dataset.theme = state.settings.theme;

  // Register OS "open with" listener early (the preload script buffers events).
  window.api.onOpenFiles(async (paths) => {
    if (!Array.isArray(paths) || !paths.length) return;
    try {
      const payloads = await window.api.readFiles(paths);
      if (payloads.length) await importPayloads(payloads);
    } catch (err) {
      toast(`读取文件失败：${friendlyError(err)}`, 'error');
    }
  });

  try {
    state.info = await window.api.appInfo();
  } catch (_) { /* ignore */ }
  if (state.info) {
    document.body.classList.add(`platform-${state.info.platform}`);
    els.footVersion.textContent = `v${state.info.version}`;
  }

  reader = createReader({
    initialSettings: state.settings,
    hooks: {
      updateBook,
      updateSettings,
      changeEncoding,
      closeBook: closeReader,
      toast,
    },
  });
  reader.applySettings(state.settings);

  bindTitlebar();
  bindShelf();
  bindGlobalKeys();
  initDrop();

  try {
    const lib = await window.api.libraryLoad();
    state.books = Array.isArray(lib?.books) ? lib.books : [];
  } catch (err) {
    toast(`读取书架失败：${friendlyError(err)}`, 'error', 4400);
  }
  renderLibrary();
  document.body.classList.remove('booting');
}

init().catch((err) => {
  console.error('[moyue] init failed', err);
  document.body.classList.remove('booting');
  toast(`应用初始化失败：${friendlyError(err)}`, 'error', 5000);
});
