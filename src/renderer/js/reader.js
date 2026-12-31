import {
  $, $$, clamp, debounce, escapeHtml, formatCount, formatDate, icon,
  nextFrame, padNumber, readingMinutes, uid,
} from './util.js';
import { ENCODINGS, encodingLabel } from './encoding.js';
import { fractionAt, getLowerCache, locateFraction } from './parser.js';
import { ensureBlockNovel } from './book-model.js';
import {
  DEFAULT_SETTINGS, FONTS, FONT_SIZE_MAX, FONT_SIZE_MIN, LINE_HEIGHT_MAX,
  LINE_HEIGHT_MIN, PAGE_WIDTHS, THEMES, normalizeSettings,
} from './config.js';

const SEARCH_LIMIT = 120;
const SEARCH_HARD_CAP = 999;

export function createReader({ initialSettings, hooks }) {
  // -------------------------------------------------------------------------
  // DOM references
  // -------------------------------------------------------------------------
  const el = {
    readerView: $('#readerView'),
    readerStage: $('#readerStage'),
    pageViewport: $('#pageViewport'),
    pageTrack: $('#pageTrack'),
    scrollViewport: $('#scrollViewport'),
    scrollContent: $('#scrollContent'),
    runBook: $('#runBook'),
    runChapter: $('#runChapter'),
    crumbBook: $('#crumbBook'),
    crumbChapter: $('#crumbChapter'),
    rtBookMeta: $('#rtBookMeta'),
    btnOpenToc: $('#btnOpenToc'),
    btnOpenSearch: $('#btnOpenSearch'),
    btnOpenSettings: $('#btnOpenSettings'),
    btnBookmark: $('#btnBookmark'),
    bmLabel: $('#bmLabel'),
    bmIco: $('#btnBookmark .bm-ico'),
    btnPrevChapter: $('#btnPrevChapter'),
    btnNextChapter: $('#btnNextChapter'),
    btnPrevPage: $('#btnPrevPage'),
    btnNextPage: $('#btnNextPage'),
    pageStatus: $('#pageStatus'),
    scrollStatus: $('#scrollStatus'),
    overallSlider: $('#overallSlider'),
    overallFill: $('#overallFill'),
    sliderTip: $('#sliderTip'),
    readerLoading: $('#readerLoading'),
    loadingText: $('#loadingText'),

    drawerBackdrop: $('#drawerBackdrop'),
    tocDrawer: $('#tocDrawer'),
    settingsDrawer: $('#settingsDrawer'),
    tabChapters: $('#tabChapters'),
    tabBookmarks: $('#tabBookmarks'),
    tocPane: $('#tocPane'),
    bookmarkPane: $('#bookmarkPane'),
    tocFilter: $('#tocFilter'),
    tocList: $('#tocList'),
    bookmarkList: $('#bookmarkList'),
    tocCount: $('#tocCount'),
    bmCount: $('#bmCount'),

    themeGrid: $('#themeGrid'),
    fontGrid: $('#fontGrid'),
    themeName: $('#themeName'),
    fontSizeRange: $('#fontSizeRange'),
    fontSizeVal: $('#fontSizeVal'),
    fontMinus: $('#fontMinus'),
    fontPlus: $('#fontPlus'),
    lineHeightRange: $('#lineHeightRange'),
    lineHeightVal: $('#lineHeightVal'),
    widthSeg: $('#widthSeg'),
    widthVal: $('#widthVal'),
    modeSeg: $('#modeSeg'),
    modeVal: $('#modeVal'),
    indentSwitch: $('#indentSwitch'),
    encodingSection: $('#encodingSection'),
    encodingSelect: $('#encodingSelect'),
    encodingBadge: $('#encodingBadge'),
    btnResetSettings: $('#btnResetSettings'),

    searchModal: $('#searchModal'),
    searchInput: $('#searchInput'),
    searchClearInput: $('#searchClearInput'),
    searchCloseBtn: $('#searchCloseBtn'),
    searchMeta: $('#searchMeta'),
    searchResults: $('#searchResults'),
    btnClearHighlight: $('#btnClearHighlight'),
  };

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  let settings = normalizeSettings(initialSettings);
  let book = null;
  let novel = null;
  let chapter = null;
  let chapterIndex = 0;

  let pageIndex = 0;
  let pageCount = 1;
  let pageWidth = 0;
  let pageStarts = [0];
  let lastPageW = 0;
  let lastPageH = 0;

  let lastScrollRatio = 0;
  let lastScrollW = 0;
  let lastScrollH = 0;

  let highlightQuery = '';
  let activeHit = null; // { chapterIndex, blockIndex, blockOffset }

  let activeDrawer = null; // 'toc' | 'settings'
  let tocTab = 'chapters';
  let tocFilter = '';
  let tocLimit = 300;

  const emptySearch = () => ({
    open: false, query: '', results: [], total: 0, activeIndex: -1, capped: false, lastJumpedQuery: '',
  });
  let search = emptySearch();

  let saveTimer = null;
  let searchTimer = null;
  let clickTimer = null;
  let sliderTipTimer = null;
  let scrollRaf = 0;
  let resizeRaf = 0;
  let sliderDragging = false;
  let wheelAccum = 0;
  let wheelLastAt = 0;
  let wheelStreamTurned = false;
  let wheelCooldownUntil = 0;

  // -------------------------------------------------------------------------
  // Settings rendering
  // -------------------------------------------------------------------------
  function setRangeFill(input) {
    if (!input) return;
    const min = Number(input.min);
    const max = Number(input.max);
    const value = Number(input.value);
    const pct = max > min ? clamp((value - min) / (max - min), 0, 1) * 100 : 0;
    input.style.setProperty('--p', `${pct}%`);
  }

  function renderSettingOptions() {
    el.themeGrid.innerHTML = THEMES.map((t) => `
      <button class="theme-option" type="button" data-theme="${t.id}" title="${t.name}" aria-label="主题：${t.name}">
        <span class="theme-swatch" style="background:linear-gradient(140deg, ${t.bg} 0%, ${t.bg} 52%, ${t.bg2} 52%, ${t.bg2} 100%);color:${t.ink}">阅</span>
        <span class="theme-name">${t.name}</span>
      </button>
    `).join('');
    el.fontGrid.innerHTML = FONTS.map((f) => `
      <button class="font-option" type="button" data-font="${f.id}" aria-label="字体：${f.name}">
        <span class="font-sample ${f.id}" style="font-family:${f.family}">阅</span>
        <span class="font-name">${f.name}</span>
      </button>
    `).join('');
    el.encodingSelect.innerHTML = ENCODINGS.map((e) => `<option value="${e.value}">${e.label}</option>`).join('');
  }

  function applyCssVars() {
    const font = FONTS.find((f) => f.id === settings.font) || FONTS[0];
    el.readerView.style.setProperty('--reader-font-family', font.family);
    el.readerView.style.setProperty('--reader-font-size', `${settings.fontSize}px`);
    el.readerView.style.setProperty('--reader-line-height', String(settings.lineHeight));
    el.readerView.style.setProperty('--page-width', `${settings.pageWidth}px`);
    el.readerView.style.setProperty('--reader-indent', settings.indent ? '2em' : '0em');
  }

  function syncSettingsControls() {
    el.themeGrid.querySelectorAll('.theme-option').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.theme === settings.theme);
    });
    const theme = THEMES.find((t) => t.id === settings.theme) || THEMES[0];
    el.themeName.textContent = theme.name;

    el.fontGrid.querySelectorAll('.font-option').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.font === settings.font);
    });

    el.fontSizeRange.value = String(settings.fontSize);
    el.fontSizeVal.textContent = String(settings.fontSize);
    setRangeFill(el.fontSizeRange);
    el.fontMinus.disabled = settings.fontSize <= FONT_SIZE_MIN;
    el.fontPlus.disabled = settings.fontSize >= FONT_SIZE_MAX;

    el.lineHeightRange.value = String(settings.lineHeight);
    el.lineHeightVal.textContent = settings.lineHeight.toFixed(2).replace(/0$/, '');
    setRangeFill(el.lineHeightRange);

    el.widthSeg.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.width) === settings.pageWidth);
    });
    el.widthVal.textContent = (PAGE_WIDTHS.find((w) => w.value === settings.pageWidth) || PAGE_WIDTHS[1]).label;

    el.modeSeg.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === settings.mode);
    });
    el.modeVal.textContent = settings.mode === 'scroll' ? '滚动' : '翻页';

    el.indentSwitch.classList.toggle('active', settings.indent);
    el.indentSwitch.setAttribute('aria-checked', String(settings.indent));
  }

  function syncEncodingControls() {
    if (!book) {
      if (el.encodingSection) el.encodingSection.classList.remove('hidden');
      el.encodingSelect.value = 'auto';
      el.encodingBadge.textContent = '自动检测';
      return;
    }
    if (book.format === 'epub') {
      if (el.encodingSection) el.encodingSection.classList.add('hidden');
      el.encodingBadge.textContent = 'EPUB';
      return;
    }
    if (el.encodingSection) el.encodingSection.classList.remove('hidden');
    const choice = book.encodingAuto ? 'auto' : (book.encoding || 'utf-8');
    const hasOption = Array.from(el.encodingSelect.options).some((o) => o.value === choice);
    el.encodingSelect.value = hasOption ? choice : 'utf-8';
    el.encodingBadge.textContent = encodingLabel(book.encoding || 'utf-8');
  }

  function applySettings(next) {
    const prev = settings;
    const merged = normalizeSettings({ ...settings, ...(next || {}) });
    const modeChanged = prev.mode !== merged.mode;
    const layoutChanged = ['font', 'fontSize', 'lineHeight', 'pageWidth', 'indent']
      .some((key) => prev[key] !== merged[key]);
    const keepWithin = book ? getPositionWithin() : 0;

    settings = merged;
    applyCssVars();
    syncSettingsControls();
    if (!book || (!modeChanged && !layoutChanged)) return;

    if (modeChanged) el.readerView.dataset.mode = settings.mode;
    // CSS variables drive font size / line height / page width, so only rebuild
    // the DOM when the structure or the rendering mode actually changes.
    if (modeChanged || prev.indent !== merged.indent) renderChapterDom();
    if (settings.mode === 'paged') layoutPaged(keepWithin);
    else layoutScroll(keepWithin);
    afterPositionChange({ persist: true });
  }

  // -------------------------------------------------------------------------
  // Core helpers
  // -------------------------------------------------------------------------
  function totalChapters() {
    return novel ? novel.chapters.length : 0;
  }

  function shorten(text, max = 24) {
    const chars = Array.from(String(text ?? ''));
    return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('');
  }

  function getScrollRatio() {
    const vp = el.scrollViewport;
    const max = vp.scrollHeight - vp.clientHeight;
    if (max <= 1) return 0;
    return clamp(vp.scrollTop / max, 0, 1);
  }

  function getScrollReadWithin() {
    const vp = el.scrollViewport;
    const max = vp.scrollHeight - vp.clientHeight;
    if (max <= 1) return 1;
    return clamp(vp.scrollTop / max, 0, 1);
  }

  function getPositionWithin() {
    if (settings.mode === 'paged') {
      return pageCount > 0 ? pageIndex / pageCount : 0;
    }
    return getScrollRatio();
  }

  function getDisplayReadWithin() {
    if (settings.mode === 'paged') {
      return pageCount > 0 ? (pageIndex + 1) / pageCount : 1;
    }
    return getScrollReadWithin();
  }

  /** Global position (0..1) used to restore the exact page across re-parses. */
  function getPositionFraction() {
    if (!novel) return 0;
    return fractionAt(novel, chapterIndex, getPositionWithin());
  }

  /** Identifies the current visible position; used to detect navigation. */
  function getPositionKey() {
    if (!book || !novel) return '';
    if (settings.mode === 'paged') return `p|${chapterIndex}|${pageIndex}|${pageCount}`;
    return `s|${chapterIndex}|${Math.round(lastScrollRatio * 100000)}`;
  }

  function buildProgress() {
    const frac = fractionAt(novel, chapterIndex, getDisplayReadWithin());
    const within = getPositionWithin();
    return {
      chapterIndex,
      within: Math.round(within * 1e10) / 1e10,
      pageIndex: settings.mode === 'paged' ? pageIndex : 0,
      pageCount: settings.mode === 'paged' ? pageCount : 1,
      percent: clamp(Math.floor(frac * 100 + 1e-6), 0, 100),
      chapterTitle: chapter ? chapter.title : '',
    };
  }

  function persistProgress() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (!book || !novel || !chapter) return;
    hooks.updateBook(book.id, { progress: buildProgress(), lastReadAt: Date.now() });
  }

  function schedulePersist(delay = 200) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      persistProgress();
    }, delay);
  }

  function setLoading(show, text) {
    if (text) el.loadingText.textContent = text;
    el.readerLoading.classList.toggle('hidden', !show);
  }

  // -------------------------------------------------------------------------
  // Chapter rendering
  // -------------------------------------------------------------------------
  function renderBlockText(text, blockIndex) {
    const query = highlightQuery;
    if (!query) return escapeHtml(text);
    const needsLower = /[a-z]/i.test(query);
    const haystack = needsLower ? text.toLowerCase() : text;
    const needle = needsLower ? query.toLowerCase() : query;
    if (!needle) return escapeHtml(text);

    let out = '';
    let last = 0;
    let cursor = haystack.indexOf(needle, 0);
    let count = 0;
    while (cursor !== -1 && count < 400) {
      out += escapeHtml(text.slice(last, cursor));
      const isCurrent = Boolean(activeHit)
        && activeHit.chapterIndex === chapterIndex
        && activeHit.blockIndex === blockIndex
        && activeHit.blockOffset === cursor;
      const matched = text.slice(cursor, cursor + needle.length);
      out += `<mark class="hit${isCurrent ? ' current' : ''}"${isCurrent ? ' data-current-hit="1"' : ''}>${escapeHtml(matched)}</mark>`;
      last = cursor + needle.length;
      count += 1;
      cursor = haystack.indexOf(needle, last);
    }
    out += escapeHtml(text.slice(last));
    return out;
  }

  function assetUrl(kind, ...parts) {
    return `moyue-asset://${kind}/${parts.map((p) => encodeURIComponent(String(p))).join('/')}`;
  }

  function renderBlock(block, blockIndex) {
    if (!block) return '';
    if (block.type === 'img') {
      if (!block.asset || !book) return '';
      const src = assetUrl('asset', book.id, block.asset);
      const w = Number(block.width) || 0;
      const h = Number(block.height) || 0;
      const dims = w > 0 && h > 0 ? ` width="${w}" height="${h}"` : '';
      return `<figure class="block-img-wrap" data-b="${blockIndex}"><img class="block-img" src="${escapeHtml(src)}" alt="${escapeHtml(block.alt || '')}"${dims} loading="lazy" draggable="false"></figure>`;
    }
    if (block.type === 'hr') {
      return `<div class="block-hr" data-b="${blockIndex}" aria-hidden="true"></div>`;
    }
    const text = String(block.text ?? '');
    if (!text) return '';
    const inner = renderBlockText(text, blockIndex);
    if (block.type === 'h') {
      const level = clamp(Number(block.level) || 2, 1, 6);
      return `<h${level} class="block-heading block-h${level}" data-b="${blockIndex}">${inner}</h${level}>`;
    }
    if (block.type === 'quote') {
      return `<blockquote class="block-quote" data-b="${blockIndex}">${inner}</blockquote>`;
    }
    return `<p class="para" data-b="${blockIndex}">${inner}</p>`;
  }

  function renderChapterDom() {
    if (!novel || !chapter) return;
    const total = totalChapters();
    const hasNext = chapterIndex < total - 1;
    const blocks = Array.isArray(chapter.blocks) ? chapter.blocks : [];
    const blocksHtml = blocks.map((block, i) => renderBlock(block, i)).join('');

    let endHtml = '';
    if (settings.mode === 'scroll') {
      endHtml = `
        <div class="chapter-end">
          <div class="chapter-end-ornament">${hasNext ? '本章完' : '全书完'}</div>
          ${hasNext
            ? `<button class="chapter-end-btn" type="button" data-action="next-chapter">阅读下一章 ${icon('arrow-right', 15)}</button>`
            : '<p class="chapter-end-fin">感谢阅读，愿故事常伴。</p>'}
        </div>`;
    }

    const eyebrow = `CHAPTER ${padNumber(chapterIndex + 1, 2)}<span class="eyebrow-dot">·</span>${formatCount(chapter.charCount)}<span class="eyebrow-dot">·</span>约 ${readingMinutes(chapter.charCount)} 分钟`;
    const html = `
      <article class="chapter-content${settings.indent ? '' : ' no-indent'}">
        <header class="chapter-heading">
          <div class="chapter-eyebrow">${eyebrow}</div>
          <h1 class="chapter-title">${escapeHtml(chapter.title)}</h1>
        </header>
        ${blocksHtml || '<p class="chapter-placeholder">本章暂无正文内容。</p>'}
        ${endHtml}
      </article>`;

    if (settings.mode === 'paged') {
      el.pageTrack.innerHTML = html;
      el.scrollContent.innerHTML = '';
    } else {
      el.scrollContent.innerHTML = html;
      el.pageTrack.innerHTML = '';
    }
    bindBlockImageLoads();
  }

  // Width/height attributes reserve each illustration's box before the image
  // decodes. If an image still changes size (e.g. missing dimensions), refresh
  // the layout once it finishes so page numbers stay accurate.
  function bindBlockImageLoads() {
    const root = settings.mode === 'paged' ? el.pageTrack : el.scrollContent;
    root.querySelectorAll('img.block-img').forEach((img) => {
      if (img.complete) return;
      const refresh = () => {
        if (!book || !novel || !chapter) return;
        if (settings.mode === 'paged') {
          layoutPaged(pageCount > 0 ? pageIndex / pageCount : 0);
          afterPositionChange({ persist: false });
        } else {
          layoutScroll(lastScrollRatio);
          afterPositionChange({ persist: false });
        }
      };
      img.addEventListener('load', refresh, { once: true });
      img.addEventListener('error', refresh, { once: true });
    });
  }

  function updateChrome() {
    if (!book || !chapter) return;
    el.runBook.textContent = book.title;
    el.runChapter.textContent = chapter.title;
    el.crumbBook.textContent = book.title;
    el.crumbChapter.textContent = chapter.title;
  }

  // -------------------------------------------------------------------------
  // Paged layout
  // -------------------------------------------------------------------------
  function measurePageStarts(width, pages) {
    const starts = [];
    const trackLeft = el.pageTrack.getBoundingClientRect().left;
    const blocks = el.pageTrack.querySelectorAll('[data-b]');
    blocks.forEach((node) => {
      const bi = Number(node.dataset.b);
      const rect = node.getBoundingClientRect();
      const pg = clamp(Math.floor((rect.left - trackLeft + 2) / width), 0, pages - 1);
      starts[bi] = pg;
    });
    const result = new Array(pages).fill(0);
    let cur = 0;
    for (let pg = 0; pg < pages; pg += 1) {
      while (cur + 1 < starts.length && (starts[cur + 1] ?? Infinity) <= pg) cur += 1;
      result[pg] = cur;
    }
    pageStarts = result;
  }

  function findHitPage(width, pages) {
    const mark = el.pageTrack.querySelector('[data-current-hit="1"]');
    const trackRect = el.pageTrack.getBoundingClientRect();
    if (mark) {
      const rect = mark.getBoundingClientRect();
      const x = rect.left - trackRect.left + Math.min(Math.max(rect.width / 2, 1), width / 2);
      return clamp(Math.floor(x / width), 0, pages - 1);
    }
    if (activeHit && activeHit.chapterIndex === chapterIndex) {
      const node = el.pageTrack.querySelector(`[data-b="${activeHit.blockIndex}"]`);
      if (node) {
        const rect = node.getBoundingClientRect();
        return clamp(Math.floor((rect.left - trackRect.left + 2) / width), 0, pages - 1);
      }
    }
    return null;
  }

  function applyPageTransform(animate) {
    const track = el.pageTrack;
    if (!animate) track.classList.add('no-animation');
    track.style.transform = `translate3d(${-pageIndex * pageWidth}px, 0, 0)`;
    if (!animate) {
      requestAnimationFrame(() => {
        if (settings.mode === 'paged') track.classList.remove('no-animation');
      });
    }
  }

  function layoutPaged(within = 0, { scrollToHit = false } = {}) {
    const vp = el.pageViewport;
    const track = el.pageTrack;
    const width = Math.floor(vp.clientWidth);
    const height = Math.floor(vp.clientHeight);
    if (width < 40 || height < 40) {
      requestAnimationFrame(() => {
        if (book && settings.mode === 'paged') {
          layoutPaged(within, { scrollToHit });
          afterPositionChange({ persist: true });
        }
      });
      return;
    }
    lastPageW = width;
    lastPageH = height;
    track.classList.add('no-animation');
    track.style.width = `${width}px`;
    track.style.columnWidth = `${width}px`;
    track.style.height = `${height}px`;
    track.style.transform = 'translate3d(0, 0, 0)';
    void track.offsetWidth;

    const scrollWidth = track.scrollWidth;
    let pages = Math.max(1, Math.round(scrollWidth / width));
    // Guard against a stray pixel of overflow creating an empty trailing page.
    if (pages > 1 && scrollWidth <= (pages - 1) * width + width * 0.55) pages -= 1;
    pageWidth = width;
    pageCount = pages;
    measurePageStarts(width, pages);

    let target;
    if (scrollToHit) {
      const hitPage = findHitPage(width, pages);
      target = hitPage !== null ? hitPage : Math.floor(clamp(within, 0, 0.9999) * pages + 1e-5);
    } else if (within >= 0.9999) {
      target = pages - 1;
    } else {
      // Small epsilon compensates for floating-point error when a stored
      // pageIndex / pageCount ratio is multiplied back by pageCount.
      target = Math.floor(clamp(within, 0, 0.9999) * pages + 1e-5);
    }
    pageIndex = clamp(target, 0, pages - 1);
    applyPageTransform(false);
  }

  // -------------------------------------------------------------------------
  // Scroll layout
  // -------------------------------------------------------------------------
  function layoutScroll(within = 0, { scrollToHit = false } = {}) {
    const vp = el.scrollViewport;
    lastScrollW = Math.floor(vp.clientWidth);
    lastScrollH = Math.floor(vp.clientHeight);
    pageCount = 1;
    pageIndex = 0;
    vp.scrollTop = 0;

    if (scrollToHit) {
      const mark = vp.querySelector('[data-current-hit="1"]');
      const fallback = activeHit && activeHit.chapterIndex === chapterIndex
        ? vp.querySelector(`[data-b="${activeHit.blockIndex}"]`) : null;
      const target = mark || fallback;
      if (target) {
        const vpRect = vp.getBoundingClientRect();
        const rect = target.getBoundingClientRect();
        const delta = rect.top - vpRect.top - Math.min(130, vp.clientHeight * 0.32);
        vp.scrollTop = Math.max(0, vp.scrollTop + delta);
      }
    } else {
      const max = Math.max(0, vp.scrollHeight - vp.clientHeight);
      vp.scrollTop = within >= 0.9999 ? max : clamp(within, 0, 1) * max;
    }
    lastScrollRatio = getScrollRatio();
  }

  // -------------------------------------------------------------------------
  // Navigation & UI sync
  // -------------------------------------------------------------------------
  function renderAt(index, within = 0, options = {}) {
    if (!novel) return;
    const total = totalChapters();
    chapterIndex = clamp(Math.floor(Number(index) || 0), 0, total - 1);
    chapter = novel.chapters[chapterIndex];
    pageIndex = 0;
    pageCount = 1;
    lastScrollRatio = 0;

    renderChapterDom();
    updateChrome();
    if (settings.mode === 'paged') {
      layoutPaged(clamp(within, 0, 0.9999), { scrollToHit: Boolean(options.scrollToHit) });
    } else {
      layoutScroll(clamp(within, 0, 0.9999), { scrollToHit: Boolean(options.scrollToHit) });
    }
    afterPositionChange({ persist: options.persist !== false });
  }

  function goToChapter(index, within = 0, options = {}) {
    if (!novel) return;
    const total = totalChapters();
    if (index < 0 || index >= total) return;
    renderAt(index, within, { persist: true, scrollToHit: Boolean(options.scrollToHit) });
  }

  function turnPage(delta) {
    if (!book || !novel || settings.mode !== 'paged') return;
    const target = pageIndex + delta;
    if (target >= 0 && target < pageCount) {
      pageIndex = target;
      applyPageTransform(true);
      afterPositionChange({ persist: true });
      return;
    }
    if (delta > 0) {
      if (chapterIndex < totalChapters() - 1) {
        goToChapter(chapterIndex + 1, 0);
      } else {
        hooks.toast('已经读到全书末尾了', 'info');
      }
    } else if (chapterIndex > 0) {
      goToChapter(chapterIndex - 1, 0.9999);
    } else {
      hooks.toast('已经是全书开头了', 'info');
    }
  }

  function updateTopbarUi() {
    if (!book || !novel || !chapter) return;
    const progress = buildProgress();
    el.rtBookMeta.textContent = `第 ${chapterIndex + 1} / ${totalChapters()} 章 · ${progress.percent}%`;
  }

  function updatePaginationUi() {
    if (!book || !novel) return;
    const total = totalChapters();
    el.btnPrevChapter.disabled = chapterIndex <= 0;
    el.btnNextChapter.disabled = chapterIndex >= total - 1;
    if (settings.mode === 'paged') {
      el.pageStatus.textContent = `${pageIndex + 1} / ${pageCount}`;
      const atStart = chapterIndex === 0 && pageIndex === 0;
      const atEnd = chapterIndex === total - 1 && pageIndex >= pageCount - 1;
      el.btnPrevPage.disabled = atStart;
      el.btnNextPage.disabled = atEnd;
      el.readerStage.classList.toggle('at-start', atStart);
      el.readerStage.classList.toggle('at-end', atEnd);
    } else {
      el.scrollStatus.textContent = `本章 ${Math.round(getScrollReadWithin() * 100)}%`;
      el.readerStage.classList.toggle('at-start', false);
      el.readerStage.classList.toggle('at-end', false);
    }
  }

  function updateSliderUi(force = false) {
    if (!book || !novel) return;
    if (sliderDragging && !force) return;
    const fraction = getOverallFraction();
    el.overallSlider.value = String(Math.round(clamp(fraction, 0, 1) * 1000));
    el.overallFill.style.width = `${clamp(fraction, 0, 1) * 100}%`;
  }

  function getOverallFraction() {
    if (!novel) return 0;
    return fractionAt(novel, chapterIndex, getDisplayReadWithin());
  }

  function updateTocActiveInDom() {
    el.tocList.querySelectorAll('.toc-item').forEach((node) => {
      node.classList.toggle('active', Number(node.dataset.index) === chapterIndex);
    });
  }

  function afterPositionChange({ persist = true } = {}) {
    if (!book || !novel) return;
    updatePaginationUi();
    updateTopbarUi();
    updateBookmarkUi();
    updateSliderUi();
    updateTocActiveInDom();
    if (persist) persistProgress();
  }

  // -------------------------------------------------------------------------
  // Bookmarks
  // -------------------------------------------------------------------------
  function findBookmarkAtCurrent() {
    if (!book) return null;
    const list = Array.isArray(book.bookmarks) ? book.bookmarks : [];
    const within = getPositionWithin();
    const tol = settings.mode === 'paged' ? 0.45 / Math.max(1, pageCount) : 0.02;
    return list.find((b) => b.chapterIndex === chapterIndex
      && Math.abs((Number(b.within) || 0) - within) <= tol) || null;
  }

  function blockTextAt(chapterRef, index) {
    const blocks = Array.isArray(chapterRef?.blocks) ? chapterRef.blocks : [];
    if (!blocks.length) return '';
    const start = clamp(Number(index) || 0, 0, blocks.length - 1);
    for (let i = start; i < blocks.length; i += 1) {
      const text = blocks[i]?.text;
      if (typeof text === 'string' && text.trim()) return text;
    }
    for (let i = start - 1; i >= 0; i -= 1) {
      const text = blocks[i]?.text;
      if (typeof text === 'string' && text.trim()) return text;
    }
    return '';
  }

  function getBookmarkExcerpt() {
    if (!chapter) return '';
    let text = '';
    if (settings.mode === 'paged') {
      const bi = pageStarts[pageIndex] ?? 0;
      text = blockTextAt(chapter, bi) || chapter.title;
    } else {
      const vpRect = el.scrollViewport.getBoundingClientRect();
      const nodes = el.scrollContent.querySelectorAll('[data-b]');
      let chosen = null;
      for (const node of nodes) {
        if (node.classList.contains('block-img-wrap') || node.classList.contains('block-hr')) continue;
        const r = node.getBoundingClientRect();
        if (r.bottom > vpRect.top + 18) { chosen = node; break; }
      }
      text = (chosen ? chosen.textContent : blockTextAt(chapter, 0)) || chapter.title;
    }
    text = String(text).replace(/\s+/g, ' ').trim();
    return text.length > 64 ? `${text.slice(0, 64)}…` : text;
  }

  function updateBookmarkUi() {
    if (!book) return;
    const existing = findBookmarkAtCurrent();
    el.btnBookmark.classList.toggle('active', Boolean(existing));
    el.btnBookmark.title = existing ? '移除当前位置书签 (Ctrl+B)' : '在当前位置添加书签 (Ctrl+B)';
    el.bmLabel.textContent = existing ? '已加书签' : '书签';
    el.bmIco.innerHTML = icon(existing ? 'bookmark-filled' : 'bookmark', 16);
  }

  function toggleBookmark() {
    if (!book || !novel || !chapter) return;
    const existing = findBookmarkAtCurrent();
    if (existing) {
      const bookmarks = (book.bookmarks || []).filter((b) => b.id !== existing.id);
      book.bookmarks = bookmarks;
      hooks.updateBook(book.id, { bookmarks });
      renderBookmarks();
      updateBookmarkUi();
      hooks.toast('已移除当前位置的书签', 'info');
      return;
    }
    const item = {
      id: uid('bm'),
      chapterIndex,
      within: Math.round(getPositionWithin() * 1e10) / 1e10,
      chapterTitle: chapter.title,
      excerpt: getBookmarkExcerpt(),
      createdAt: Date.now(),
    };
    const bookmarks = [...(book.bookmarks || []), item]
      .sort((a, b) => a.chapterIndex - b.chapterIndex || (Number(a.within) || 0) - (Number(b.within) || 0));
    book.bookmarks = bookmarks;
    hooks.updateBook(book.id, { bookmarks });
    renderBookmarks();
    updateBookmarkUi();
    hooks.toast(`已添加书签 · ${shorten(chapter.title, 18)}`, 'success');
  }

  function renderBookmarks() {
    const list = Array.isArray(book?.bookmarks) ? book.bookmarks : [];
    el.bmCount.textContent = String(list.length);
    el.tocCount.textContent = novel ? String(novel.chapters.length) : '0';
    if (!list.length) {
      el.bookmarkList.innerHTML = `
        <div class="bookmark-empty">
          <div class="bm-empty-ico">${icon('bookmark', 24)}</div>
          <h4>还没有书签</h4>
          <p>阅读时点击右上角的「书签」，把喜欢的段落或页面留在这里。</p>
        </div>`;
      return;
    }
    const sorted = list.slice().sort((a, b) => a.chapterIndex - b.chapterIndex || (Number(a.within) || 0) - (Number(b.within) || 0));
    el.bookmarkList.innerHTML = sorted.map((b) => {
      const percent = Math.round((Number(b.within) || 0) * 100);
      return `
        <button class="bm-item" type="button" data-id="${escapeHtml(b.id)}">
          <div class="bm-chapter">${icon('bookmark-filled', 14)}<span>${escapeHtml(b.chapterTitle || `第 ${b.chapterIndex + 1} 章`)}</span></div>
          <p class="bm-excerpt">${escapeHtml(b.excerpt || '')}</p>
          <div class="bm-date">${escapeHtml(formatDate(b.createdAt))}${percent > 0 ? ` · 章节内 ${percent}%` : ''}</div>
          <span class="bm-del" role="button" tabindex="-1" data-action="delete-bookmark" title="删除书签" aria-label="删除书签">${icon('trash', 14)}</span>
        </button>`;
    }).join('');
  }

  function removeBookmark(id) {
    if (!book) return;
    const bookmarks = (book.bookmarks || []).filter((b) => b.id !== id);
    book.bookmarks = bookmarks;
    hooks.updateBook(book.id, { bookmarks });
    renderBookmarks();
    updateBookmarkUi();
    hooks.toast('已删除书签', 'info');
  }

  function jumpToBookmark(id) {
    if (!book || !novel) return;
    const item = (book.bookmarks || []).find((b) => b.id === id);
    if (!item) return;
    closeDrawers();
    goToChapter(item.chapterIndex, clamp(Number(item.within) || 0, 0, 0.9999));
  }

  // -------------------------------------------------------------------------
  // TOC
  // -------------------------------------------------------------------------
  function scrollActiveTocIntoView() {
    if (!el.tocDrawer.classList.contains('open') || tocTab !== 'chapters') return;
    const active = el.tocList.querySelector('.toc-item.active');
    if (!active) return;
    const listRect = el.tocList.getBoundingClientRect();
    const rect = active.getBoundingClientRect();
    if (rect.top < listRect.top + 12 || rect.bottom > listRect.bottom - 12) {
      active.scrollIntoView({ block: 'center' });
    }
  }

  function renderTocList() {
    if (!novel) {
      el.tocList.innerHTML = '';
      el.tocCount.textContent = '0';
      return;
    }
    const total = totalChapters();
    el.tocCount.textContent = String(total);
    const q = tocFilter.trim().toLowerCase();
    const items = [];
    for (let i = 0; i < total; i += 1) {
      const title = novel.chapters[i].title;
      if (!q || title.toLowerCase().includes(q)) items.push({ i, title });
    }
    const slice = items.slice(0, tocLimit);
    let html = slice.map(({ i, title }) => `
      <button class="toc-item${i === chapterIndex ? ' active' : ''}" type="button" data-index="${i}">
        <span class="toc-num">${padNumber(i + 1, 2)}</span>
        <span class="toc-name">${escapeHtml(title)}</span>
      </button>`).join('');
    if (!slice.length) {
      html = `<div class="toc-empty">${q ? '目录里没有找到匹配的章节' : '本书暂无目录'}</div>`;
    } else if (items.length > tocLimit) {
      html += `<button class="toc-load-more" type="button">加载更多章节（还有 ${items.length - tocLimit} 章）</button>`;
    }
    el.tocList.innerHTML = html;
  }

  function switchTocTab(tab) {
    tocTab = tab === 'bookmarks' ? 'bookmarks' : 'chapters';
    const isChapters = tocTab === 'chapters';
    el.tabChapters.classList.toggle('active', isChapters);
    el.tabBookmarks.classList.toggle('active', !isChapters);
    el.tabChapters.setAttribute('aria-selected', String(isChapters));
    el.tabBookmarks.setAttribute('aria-selected', String(!isChapters));
    el.tocPane.classList.toggle('hidden', !isChapters);
    el.bookmarkPane.classList.toggle('hidden', isChapters);
    if (isChapters) {
      requestAnimationFrame(() => setTimeout(scrollActiveTocIntoView, 40));
    } else {
      renderBookmarks();
    }
  }

  // -------------------------------------------------------------------------
  // Drawers
  // -------------------------------------------------------------------------
  function openDrawer(name) {
    if (!book) return;
    activeDrawer = name;
    el.drawerBackdrop.classList.add('show');
    el.tocDrawer.classList.toggle('open', name === 'toc');
    el.settingsDrawer.classList.toggle('open', name === 'settings');
    el.tocDrawer.setAttribute('aria-hidden', String(name !== 'toc'));
    el.settingsDrawer.setAttribute('aria-hidden', String(name !== 'settings'));
    el.btnOpenToc.classList.toggle('active', name === 'toc');
    el.btnOpenSettings.classList.toggle('active', name === 'settings');

    if (name === 'toc') {
      // Each visit starts with the complete table of contents.
      tocFilter = '';
      el.tocFilter.value = '';
      tocTab = 'chapters';
      // Keep chapters already expanded in this session, and always make sure
      // the current chapter is part of the rendered slice.
      tocLimit = Math.max(tocLimit, 300, Math.ceil((chapterIndex + 1) / 300) * 300);
      renderTocList();
      renderBookmarks();
      switchTocTab('chapters');
      el.tocList.scrollTop = 0;
    } else {
      syncSettingsControls();
      syncEncodingControls();
    }
  }

  function closeDrawers() {
    if (!activeDrawer) {
      el.drawerBackdrop.classList.remove('show');
      return;
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement && (el.tocDrawer.contains(active) || el.settingsDrawer.contains(active))) {
      active.blur();
    }
    activeDrawer = null;
    el.drawerBackdrop.classList.remove('show');
    el.tocDrawer.classList.remove('open');
    el.settingsDrawer.classList.remove('open');
    el.tocDrawer.setAttribute('aria-hidden', 'true');
    el.settingsDrawer.setAttribute('aria-hidden', 'true');
    el.btnOpenToc.classList.remove('active');
    el.btnOpenSettings.classList.remove('active');
  }

  // -------------------------------------------------------------------------
  // Search
  // -------------------------------------------------------------------------
  function updateSearchClearBtn() {
    el.searchClearInput.style.visibility = el.searchInput.value ? 'visible' : 'hidden';
  }

  function updateHighlightButton() {
    el.btnClearHighlight.classList.toggle('hidden', !highlightQuery);
  }

  function renderSearchIdle() {
    search.results = [];
    search.total = 0;
    search.activeIndex = -1;
    search.capped = false;
    search.lastJumpedQuery = '';
    el.searchMeta.textContent = '输入关键词，搜索全书正文与章节标题';
    el.searchResults.innerHTML = `
      <div class="search-empty">
        <div class="se-ico">${icon('search', 22)}</div>
        <h4>在整本书里找一找</h4>
        <p>可以搜索人物、地点或任意句子。按 Enter 直接打开第一条结果。</p>
      </div>`;
    updateHighlightButton();
  }

  function buildSnippet(r) {
    const before = r.before ? `${r.beforeClipped ? '…' : ''}${escapeHtml(r.before)}` : (r.beforeClipped ? '…' : '');
    const after = r.after ? `${escapeHtml(r.after)}${r.afterClipped ? '…' : ''}` : (r.afterClipped ? '…' : '');
    return `${before}<mark>${escapeHtml(r.match)}</mark>${after}`;
  }

  function runSearch(queryRaw) {
    if (!novel) return;
    const raw = String(queryRaw ?? '');
    const query = raw.trim();
    search.query = query;
    search.activeIndex = -1;
    updateSearchClearBtn();

    if (!query) {
      renderSearchIdle();
      return;
    }

    const queryLower = query.toLowerCase();
    const needsLower = /[a-z]/i.test(query);
    const chapters = novel.chapters;
    const results = [];
    let total = 0;
    let capped = false;

    outer:
    for (let ci = 0; ci < chapters.length; ci += 1) {
      const ch = chapters[ci];

      // Chapter title matches
      const titleHay = needsLower ? ch.title.toLowerCase() : ch.title;
      const titleIdx = titleHay.indexOf(queryLower);
      if (titleIdx !== -1) {
        total += 1;
        if (results.length < SEARCH_LIMIT) {
          const match = ch.title.slice(titleIdx, titleIdx + query.length);
          const after = ch.title.slice(titleIdx + query.length);
          results.push({
            chapterIndex: ci, blockIndex: -1, blockOffset: titleIdx, source: 'title',
            before: '章节标题：', beforeClipped: false, match, after, afterClipped: false,
          });
        }
      }

      const blocks = Array.isArray(ch.blocks) ? ch.blocks : [];
      let lowerBlocks = null;
      for (let bi = 0; bi < blocks.length; bi += 1) {
        const text = typeof blocks[bi]?.text === 'string' ? blocks[bi].text : '';
        if (!text) continue;
        let hay = text;
        if (needsLower) {
          if (!lowerBlocks) lowerBlocks = getLowerCache(ch);
          hay = lowerBlocks[bi] || '';
        }
        const needle = needsLower ? queryLower : query;
        let from = 0;
        let idx = hay.indexOf(needle, from);
        while (idx !== -1) {
          total += 1;
          if (results.length < SEARCH_LIMIT) {
            const start = Math.max(0, idx - 28);
            const end = Math.min(text.length, idx + query.length + 42);
            results.push({
              chapterIndex: ci, blockIndex: bi, blockOffset: idx, source: 'content',
              before: text.slice(start, idx),
              beforeClipped: start > 0,
              match: text.slice(idx, idx + query.length),
              after: text.slice(idx + query.length, end),
              afterClipped: end < text.length,
            });
          }
          if (total >= SEARCH_HARD_CAP) {
            capped = true;
            break outer;
          }
          from = idx + Math.max(1, query.length);
          idx = hay.indexOf(needle, from);
        }
      }
      if (total >= SEARCH_HARD_CAP) {
        capped = true;
        break;
      }
    }

    search.results = results;
    search.total = total;
    search.capped = capped;
    search.activeIndex = results.length ? 0 : -1;
    updateHighlightButton();

    if (!results.length) {
      el.searchMeta.textContent = `没有找到与「${shorten(query, 20)}」相关的内容`;
      el.searchResults.innerHTML = `
        <div class="search-empty">
          <div class="se-ico">${icon('search', 22)}</div>
          <h4>没有找到相关内容</h4>
          <p>试试更短的关键词，或者换一个说法。搜索会匹配全书正文与章节标题。</p>
        </div>`;
      return;
    }

    const totalLabel = `${total}${capped ? '+' : ''}`;
    el.searchMeta.textContent = `共找到 ${totalLabel} 处匹配${total > results.length ? `，显示前 ${results.length} 处` : ''}`;
    el.searchResults.innerHTML = results.map((r, i) => `
      <button class="search-result${i === 0 ? ' active' : ''}" type="button" data-index="${i}">
        <div class="sr-chapter">${icon(r.source === 'title' ? 'book-open' : 'toc', 13)}<span>${escapeHtml(novel.chapters[r.chapterIndex].title)}</span></div>
        <div class="sr-snippet">${buildSnippet(r)}</div>
      </button>`).join('');
    el.searchResults.scrollTop = 0;
  }

  function setActiveSearchIndex(index, { scroll = true } = {}) {
    const len = search.results.length;
    if (!len) {
      search.activeIndex = -1;
      return;
    }
    const next = ((index % len) + len) % len;
    search.activeIndex = next;
    el.searchResults.querySelectorAll('.search-result').forEach((node, i) => {
      node.classList.toggle('active', i === next);
    });
    if (scroll) {
      const active = el.searchResults.querySelector('.search-result.active');
      if (active) active.scrollIntoView({ block: 'nearest' });
    }
  }

  function ensureSearchFresh() {
    const current = el.searchInput.value.trim();
    if (current !== search.query) {
      if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
      runSearch(current);
    }
  }

  function jumpToResult(index) {
    if (!novel) return;
    const r = search.results[index];
    if (!r) return;
    const q = search.query;
    if (q) highlightQuery = q;
    if (r.source === 'content') {
      activeHit = { chapterIndex: r.chapterIndex, blockIndex: r.blockIndex, blockOffset: r.blockOffset };
    } else {
      activeHit = null;
    }
    updateHighlightButton();
    closeSearch();
    renderAt(r.chapterIndex, 0, { persist: true, scrollToHit: r.source === 'content' });
  }

  function openSearch() {
    if (!book) return;
    closeDrawers();
    search.open = true;
    el.searchModal.classList.remove('hidden');
    const initial = highlightQuery || el.searchInput.value || '';
    el.searchInput.value = initial;
    updateSearchClearBtn();
    if (initial.trim()) runSearch(initial);
    else renderSearchIdle();
    updateHighlightButton();
    requestAnimationFrame(() => {
      el.searchInput.focus();
      el.searchInput.select();
    });
  }

  function closeSearch() {
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    search.open = false;
    el.searchModal.classList.add('hidden');
    el.searchInput.blur();
    updateHighlightButton();
  }

  function clearHighlight() {
    if (!book) return;
    const within = getPositionWithin();
    highlightQuery = '';
    activeHit = null;
    el.searchInput.value = '';
    updateSearchClearBtn();
    updateHighlightButton();
    if (!novel) return;
    renderChapterDom();
    if (settings.mode === 'paged') layoutPaged(within);
    else layoutScroll(within);
    afterPositionChange({ persist: false });
  }

  // -------------------------------------------------------------------------
  // Overall progress slider
  // -------------------------------------------------------------------------
  function showSliderTip(fraction) {
    const loc = locateFraction(novel, fraction);
    const title = novel.chapters[loc.chapterIndex]?.title || '';
    el.sliderTip.textContent = `${shorten(title, 18)} · ${Math.floor(clamp(fraction, 0, 1) * 100 + 1e-6)}%`;
    el.sliderTip.style.left = `clamp(104px, ${clamp(fraction, 0, 1) * 100}%, calc(100% - 104px))`;
    el.sliderTip.classList.add('show');
    if (sliderTipTimer) { clearTimeout(sliderTipTimer); sliderTipTimer = null; }
  }

  function hideSliderTipSoon(delay = 900) {
    if (sliderTipTimer) clearTimeout(sliderTipTimer);
    sliderTipTimer = setTimeout(() => {
      el.sliderTip.classList.remove('show');
      sliderTipTimer = null;
    }, delay);
  }

  function jumpToFraction(fraction) {
    if (!novel) return;
    const loc = locateFraction(novel, clamp(fraction, 0, 1));
    renderAt(loc.chapterIndex, loc.within, { persist: true });
  }

  // -------------------------------------------------------------------------
  // Open / close / replace
  // -------------------------------------------------------------------------
  function resetTransientUi() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
    if (sliderTipTimer) { clearTimeout(sliderTipTimer); sliderTipTimer = null; }
    sliderDragging = false;
    wheelAccum = 0;
    wheelLastAt = 0;
    wheelStreamTurned = false;
    wheelCooldownUntil = 0;
    el.overallSlider.classList.remove('dragging');
    el.sliderTip.classList.remove('show');
    if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
  }

  function open({ book: targetBook, novel: parsedNovel, startProgress = null }) {
    resetTransientUi();
    closeDrawers();
    closeSearch();
    book = targetBook;
    novel = ensureBlockNovel(parsedNovel);
    highlightQuery = '';
    activeHit = null;
    tocFilter = '';
    el.tocFilter.value = '';
    tocLimit = 300;
    tocTab = 'chapters';
    search = emptySearch();

    el.readerView.dataset.mode = settings.mode;
    el.searchInput.value = '';
    updateSearchClearBtn();
    updateHighlightButton();
    applyCssVars();
    syncSettingsControls();
    syncEncodingControls();

    const total = totalChapters();
    let idx = 0;
    let within = 0;
    if (startProgress && Number.isFinite(Number(startProgress.chapterIndex))) {
      idx = clamp(Math.floor(Number(startProgress.chapterIndex) || 0), 0, total - 1);
      within = clamp(Number(startProgress.within) || 0, 0, 0.9999);
    }
    renderTocList();
    renderBookmarks();
    switchTocTab('chapters');
    renderAt(idx, within, { persist: true });
  }

  function close() {
    if (book && novel) persistProgress();
    resetTransientUi();
    closeSearch();
    closeDrawers();
    book = null;
    novel = null;
    chapter = null;
    chapterIndex = 0;
    pageIndex = 0;
    pageCount = 1;
    pageStarts = [0];
    lastScrollRatio = 0;
    highlightQuery = '';
    activeHit = null;
    search = emptySearch();
    el.pageTrack.innerHTML = '';
    el.scrollContent.innerHTML = '';
    el.pageTrack.classList.remove('no-animation');
    el.pageTrack.style.transform = 'translate3d(0, 0, 0)';
    el.rtBookMeta.textContent = '';
    el.runBook.textContent = '';
    el.runChapter.textContent = '';
    el.tocList.innerHTML = '';
    el.bookmarkList.innerHTML = '';
    el.bmLabel.textContent = '书签';
    el.bmIco.innerHTML = icon('bookmark', 16);
    el.btnBookmark.classList.remove('active');
    el.overallSlider.value = '0';
    el.overallFill.style.width = '0%';
    el.pageStatus.textContent = '1 / 1';
    el.scrollStatus.textContent = '本章 0%';
  }

  function replaceNovel({ novel: parsedNovel, start = null }) {
    if (!book) return;
    resetTransientUi();
    closeSearch();
    novel = ensureBlockNovel(parsedNovel);
    highlightQuery = '';
    activeHit = null;
    tocFilter = '';
    el.tocFilter.value = '';
    tocLimit = 300;
    search = emptySearch();
    el.searchInput.value = '';
    updateSearchClearBtn();
    updateHighlightButton();
    syncEncodingControls();
    syncSettingsControls();
    const total = totalChapters();
    const idx = clamp(Math.floor(Number(start?.chapterIndex) || 0), 0, total - 1);
    const within = clamp(Number(start?.within) || 0, 0, 0.9999);
    renderTocList();
    renderBookmarks();
    renderAt(idx, within, { persist: true });
  }

  // -------------------------------------------------------------------------
  // Event handlers
  // -------------------------------------------------------------------------
  function onWindowKeydown(e) {
    if (!book || !novel) return;
    const key = e.key;

    // --- Search modal has priority ---
    if (search.open) {
      const onButton = e.target instanceof Element && e.target.closest('button');
      if (key === 'Escape') {
        e.preventDefault();
        closeSearch();
      } else if (key === 'ArrowDown') {
        e.preventDefault();
        ensureSearchFresh();
        setActiveSearchIndex(search.activeIndex + 1, { scroll: true });
      } else if (key === 'ArrowUp') {
        e.preventDefault();
        ensureSearchFresh();
        setActiveSearchIndex(search.activeIndex - 1, { scroll: true });
      } else if (key === 'Enter' && !onButton) {
        e.preventDefault();
        ensureSearchFresh();
        const idx = search.activeIndex >= 0 ? search.activeIndex : 0;
        if (search.results[idx]) jumpToResult(idx);
      } else if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'f') {
        e.preventDefault();
        el.searchInput.focus();
        el.searchInput.select();
      }
      return;
    }

    if (key === 'Escape') {
      e.preventDefault();
      if (activeDrawer) closeDrawers();
      else hooks.closeBook();
      return;
    }

    const target = e.target instanceof Element ? e.target : null;
    const inField = target && target.closest('input, textarea, select, [contenteditable="true"]');
    const lower = key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && lower === 'f') {
      e.preventDefault();
      openSearch();
      return;
    }
    if (activeDrawer) {
      // Let drawer controls behave natively; only Esc (handled above) closes it.
      return;
    }
    if ((e.ctrlKey || e.metaKey) && lower === 'b') {
      e.preventDefault();
      toggleBookmark();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (key === '=' || key === '+')) {
      e.preventDefault();
      hooks.updateSettings({ fontSize: clamp(settings.fontSize + 1, FONT_SIZE_MIN, FONT_SIZE_MAX) });
      return;
    }
    if ((e.ctrlKey || e.metaKey) && key === '-') {
      e.preventDefault();
      hooks.updateSettings({ fontSize: clamp(settings.fontSize - 1, FONT_SIZE_MIN, FONT_SIZE_MAX) });
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (inField) return;

    const onButton = target && target.closest('button, a, [role="button"]');
    const mode = settings.mode;

    if (mode === 'paged') {
      if (key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp') {
        e.preventDefault();
        turnPage(-1);
      } else if (key === 'ArrowRight' || key === 'ArrowDown' || key === 'PageDown') {
        e.preventDefault();
        turnPage(1);
      } else if (key === ' ' && !e.shiftKey) {
        if (onButton) return;
        e.preventDefault();
        turnPage(1);
      } else if (key === ' ' && e.shiftKey) {
        if (onButton) return;
        e.preventDefault();
        turnPage(-1);
      } else if (key === 'Home') {
        e.preventDefault();
        goToChapter(chapterIndex, 0);
      } else if (key === 'End') {
        e.preventDefault();
        goToChapter(chapterIndex, 0.9999);
      }
    } else {
      const vp = el.scrollViewport;
      const page = vp.clientHeight * 0.86;
      if (key === 'ArrowDown') {
        e.preventDefault();
        vp.scrollBy({ top: 72, behavior: 'smooth' });
      } else if (key === 'ArrowUp') {
        e.preventDefault();
        vp.scrollBy({ top: -72, behavior: 'smooth' });
      } else if (key === 'PageDown') {
        e.preventDefault();
        vp.scrollBy({ top: page, behavior: 'smooth' });
      } else if (key === 'PageUp') {
        e.preventDefault();
        vp.scrollBy({ top: -page, behavior: 'smooth' });
      } else if (key === ' ' && !e.shiftKey) {
        if (onButton) return;
        e.preventDefault();
        vp.scrollBy({ top: page, behavior: 'smooth' });
      } else if (key === ' ' && e.shiftKey) {
        if (onButton) return;
        e.preventDefault();
        vp.scrollBy({ top: -page, behavior: 'smooth' });
      } else if (key === 'ArrowLeft') {
        e.preventDefault();
        goToChapter(chapterIndex - 1, 0);
      } else if (key === 'ArrowRight') {
        e.preventDefault();
        goToChapter(chapterIndex + 1, 0);
      } else if (key === 'Home') {
        e.preventDefault();
        vp.scrollTo({ top: 0, behavior: 'auto' });
      } else if (key === 'End') {
        e.preventDefault();
        vp.scrollTo({ top: vp.scrollHeight, behavior: 'auto' });
      }
    }
  }

  function onScroll() {
    if (!book || settings.mode !== 'scroll') return;
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      if (!book || settings.mode !== 'scroll') return;
      lastScrollRatio = getScrollRatio();
      updatePaginationUi();
      updateTopbarUi();
      updateBookmarkUi();
      updateSliderUi();
      schedulePersist(200);
    });
  }

  function onPageWheel(e) {
    if (!book || !novel || settings.mode !== 'paged') return;
    if (activeDrawer || search.open || e.ctrlKey) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
    const raw = e.deltaY * unit;
    if (!raw || Math.abs(raw) < 1.5) return;
    e.preventDefault();
    const now = performance.now();
    // A pause separates two scroll gestures. One continuous swipe (including
    // trackpad inertia) turns a single page, so momentum never skips pages.
    if (now - wheelLastAt > 130) {
      wheelAccum = 0;
      wheelStreamTurned = false;
    }
    wheelLastAt = now;
    if (wheelStreamTurned || now < wheelCooldownUntil) return;
    wheelAccum += raw;
    const threshold = Math.abs(raw) >= 36 ? 36 : 44;
    if (Math.abs(wheelAccum) < threshold) return;
    const dir = wheelAccum > 0 ? 1 : -1;
    wheelAccum = 0;
    wheelStreamTurned = true;
    wheelCooldownUntil = now + 320;
    turnPage(dir);
  }

  function bindEvents() {
    // Sidebar / nav in reader
    el.btnOpenToc.addEventListener('click', () => {
      if (activeDrawer === 'toc') closeDrawers();
      else openDrawer('toc');
    });
    el.btnOpenSettings.addEventListener('click', () => {
      if (activeDrawer === 'settings') closeDrawers();
      else openDrawer('settings');
    });
    el.btnOpenSearch.addEventListener('click', openSearch);
    el.btnBookmark.addEventListener('click', toggleBookmark);

    // Navigation buttons
    el.btnPrevChapter.addEventListener('click', () => goToChapter(chapterIndex - 1, 0));
    el.btnNextChapter.addEventListener('click', () => goToChapter(chapterIndex + 1, 0));
    el.btnPrevPage.addEventListener('click', () => turnPage(-1));
    el.btnNextPage.addEventListener('click', () => turnPage(1));

    // Click zones on the page (with a short delay so double-click text selection
    // and drag selection do not accidentally flip pages).
    el.pageViewport.addEventListener('click', (e) => {
      if (!book || settings.mode !== 'paged') return;
      if (e.detail > 1) {
        if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
        return;
      }
      const rect = el.pageViewport.getBoundingClientRect();
      const x = (e.clientX - rect.left) / Math.max(1, rect.width);
      let dir = 0;
      if (x < 0.28) dir = -1;
      else if (x > 0.72) dir = 1;
      if (!dir) return;
      if (clickTimer) clearTimeout(clickTimer);
      clickTimer = setTimeout(() => {
        clickTimer = null;
        if (!book || settings.mode !== 'paged' || activeDrawer || search.open) return;
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && String(sel).trim()) return;
        turnPage(dir);
      }, 280);
    });
    el.pageViewport.addEventListener('dblclick', () => {
      if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
    });
    el.readerStage.addEventListener('wheel', onPageWheel, { passive: false });
    el.scrollViewport.addEventListener('scroll', onScroll, { passive: true });
    el.scrollContent.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[data-action="next-chapter"]') : null;
      if (btn) goToChapter(chapterIndex + 1, 0);
    });

    // Overall progress slider
    el.overallSlider.addEventListener('pointerdown', () => {
      sliderDragging = true;
      el.overallSlider.classList.add('dragging');
    });
    el.overallSlider.addEventListener('input', () => {
      if (!novel) return;
      sliderDragging = true;
      el.overallSlider.classList.add('dragging');
      const f = clamp(Number(el.overallSlider.value) / 1000, 0, 1);
      el.overallFill.style.width = `${f * 100}%`;
      showSliderTip(f);
    });
    el.overallSlider.addEventListener('change', () => {
      if (!novel) return;
      const f = clamp(Number(el.overallSlider.value) / 1000, 0, 1);
      sliderDragging = false;
      el.overallSlider.classList.remove('dragging');
      showSliderTip(f);
      jumpToFraction(f);
      hideSliderTipSoon(900);
    });
    el.overallSlider.addEventListener('blur', () => {
      sliderDragging = false;
      el.overallSlider.classList.remove('dragging');
      updateSliderUi();
    });
    el.overallSlider.addEventListener('pointerenter', () => {
      if (sliderDragging || !novel) return;
      showSliderTip(Number(el.overallSlider.value) / 1000);
    });
    el.overallSlider.addEventListener('pointerleave', () => {
      if (!sliderDragging) hideSliderTipSoon(120);
    });

    // Drawer controls
    el.drawerBackdrop.addEventListener('click', closeDrawers);
    $$('[data-close-drawer]').forEach((btn) => btn.addEventListener('click', closeDrawers));
    el.tabChapters.addEventListener('click', () => switchTocTab('chapters'));
    el.tabBookmarks.addEventListener('click', () => switchTocTab('bookmarks'));
    el.tocFilter.addEventListener('input', () => {
      tocFilter = el.tocFilter.value;
      tocLimit = 300;
      renderTocList();
      el.tocList.scrollTop = 0;
    });
    el.tocList.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const loadMore = target.closest('.toc-load-more');
      if (loadMore) {
        tocLimit += 300;
        renderTocList();
        return;
      }
      const item = target.closest('.toc-item');
      if (item) {
        const index = Number(item.dataset.index);
        closeDrawers();
        if (Number.isFinite(index)) goToChapter(index, 0);
      }
    });
    el.bookmarkList.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const del = target.closest('.bm-del');
      if (del) {
        e.stopPropagation();
        const id = del.closest('.bm-item')?.dataset.id;
        if (id) removeBookmark(id);
        return;
      }
      const item = target.closest('.bm-item');
      if (item?.dataset.id) jumpToBookmark(item.dataset.id);
    });

    // Settings controls
    el.themeGrid.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('.theme-option') : null;
      if (btn?.dataset.theme) hooks.updateSettings({ theme: btn.dataset.theme });
    });
    el.fontGrid.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('.font-option') : null;
      if (btn?.dataset.font) hooks.updateSettings({ font: btn.dataset.font });
    });
    el.fontSizeRange.addEventListener('input', () => {
      hooks.updateSettings({ fontSize: Number(el.fontSizeRange.value) });
    });
    el.fontMinus.addEventListener('click', () => {
      hooks.updateSettings({ fontSize: clamp(settings.fontSize - 1, FONT_SIZE_MIN, FONT_SIZE_MAX) });
    });
    el.fontPlus.addEventListener('click', () => {
      hooks.updateSettings({ fontSize: clamp(settings.fontSize + 1, FONT_SIZE_MIN, FONT_SIZE_MAX) });
    });
    el.lineHeightRange.addEventListener('input', () => {
      hooks.updateSettings({ lineHeight: Number(el.lineHeightRange.value) });
    });
    el.widthSeg.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('button[data-width]') : null;
      if (btn) hooks.updateSettings({ pageWidth: Number(btn.dataset.width) });
    });
    el.modeSeg.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('button[data-mode]') : null;
      if (btn) hooks.updateSettings({ mode: btn.dataset.mode });
    });
    el.indentSwitch.addEventListener('click', () => {
      hooks.updateSettings({ indent: !settings.indent });
    });
    el.encodingSelect.addEventListener('change', () => {
      hooks.changeEncoding(el.encodingSelect.value);
    });
    el.btnResetSettings.addEventListener('click', () => {
      hooks.updateSettings({ ...DEFAULT_SETTINGS });
      hooks.toast('已恢复默认阅读设置', 'success');
    });

    // Search modal
    el.searchInput.addEventListener('input', () => {
      updateSearchClearBtn();
      if (searchTimer) clearTimeout(searchTimer);
      const value = el.searchInput.value;
      if (!value.trim()) {
        searchTimer = null;
        runSearch('');
        return;
      }
      searchTimer = setTimeout(() => {
        searchTimer = null;
        runSearch(el.searchInput.value);
      }, 140);
    });
    el.searchClearInput.addEventListener('click', () => {
      el.searchInput.value = '';
      updateSearchClearBtn();
      if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
      runSearch('');
      el.searchInput.focus();
    });
    el.searchCloseBtn.addEventListener('click', closeSearch);
    el.searchModal.addEventListener('click', (e) => {
      if (e.target === el.searchModal) closeSearch();
    });
    el.searchResults.addEventListener('click', (e) => {
      const node = e.target instanceof Element ? e.target.closest('.search-result') : null;
      if (!node) return;
      const idx = Number(node.dataset.index);
      if (Number.isFinite(idx)) jumpToResult(idx);
    });
    el.searchResults.addEventListener('mousemove', (e) => {
      const node = e.target instanceof Element ? e.target.closest('.search-result') : null;
      if (!node) return;
      const idx = Number(node.dataset.index);
      if (Number.isFinite(idx) && idx !== search.activeIndex) setActiveSearchIndex(idx, { scroll: false });
    });
    el.btnClearHighlight.addEventListener('click', clearHighlight);

    // Keyboard & resize
    window.addEventListener('keydown', onWindowKeydown);
    initResizeObserver();
  }

  function initResizeObserver() {
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', handleResize);
      return;
    }
    const ro = new ResizeObserver(() => {
      if (!book) return;
      if (resizeRaf) return;
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        handleResize();
      });
    });
    ro.observe(el.pageViewport);
    ro.observe(el.scrollViewport);
  }

  function handleResize() {
    if (!book || !novel) return;
    if (settings.mode === 'paged') {
      const w = Math.floor(el.pageViewport.clientWidth);
      const h = Math.floor(el.pageViewport.clientHeight);
      if (w < 40 || h < 40) return;
      if (w === lastPageW && h === lastPageH) return;
      const within = pageCount ? pageIndex / pageCount : 0;
      layoutPaged(within);
      afterPositionChange({ persist: true });
    } else {
      const w = Math.floor(el.scrollViewport.clientWidth);
      const h = Math.floor(el.scrollViewport.clientHeight);
      if (w < 40 || h < 40) return;
      if (w === lastScrollW && h === lastScrollH) return;
      layoutScroll(lastScrollRatio);
      afterPositionChange({ persist: true });
    }
  }

  // -------------------------------------------------------------------------
  // Init
  // -------------------------------------------------------------------------
  renderSettingOptions();
  applyCssVars();
  syncSettingsControls();
  syncEncodingControls();
  bindEvents();
  setLoading(false);

  return {
    open,
    close,
    isOpen: () => Boolean(book && novel),
    applySettings,
    replaceNovel,
    setLoading,
    syncEncodingControls,
    getPositionFraction,
    getPositionKey,
    openSearch,
  };
}
