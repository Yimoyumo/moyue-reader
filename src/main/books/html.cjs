'use strict';

const parse5 = require('parse5');

const SKIP_TAGS = new Set([
  'script', 'style', 'noscript', 'template', 'svg', 'math', 'audio', 'video',
  'iframe', 'object', 'embed', 'canvas', 'form', 'button', 'input', 'select',
  'textarea', 'nav', 'head', 'title', 'meta', 'link', 'base',
]);

const BLOCK_TAGS = new Set([
  'p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside',
  'figure', 'figcaption', 'blockquote', 'pre', 'ul', 'ol', 'li', 'table',
  'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5',
  'h6', 'hr', 'img', 'center', 'address', 'details', 'summary', 'fieldset',
  'dl', 'dt', 'dd',
]);

const CJK = '\\u2e80-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef\\u3000-\\u303f';
const SEP = '\uE000';
const CJK_SEP_RE = new RegExp(`([${CJK}])${SEP}+(?=[${CJK}])`, 'g');

/** Mark whitespace runs containing source line breaks so they can be dropped between CJK characters. */
function sourceText(raw) {
  return String(raw ?? '').replace(/\s+/g, (run) => (/[\r\n\t]/.test(run) ? SEP : ' '));
}

/** Normalize visible text while preserving meaningful spaces such as "第一章 启航". */
function cleanText(value) {
  let text = String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200d\ufeff]/g, '')
    .replace(/[\t\r\n\f ]+/g, ' ')
    .replace(/\u00a0/g, ' ');
  text = text.replace(CJK_SEP_RE, '$1').replace(new RegExp(`${SEP}+`, 'g'), ' ');
  return text.replace(/ {2,}/g, ' ').trim();
}

function parseXhtml(html) {
  return parse5.parse(String(html ?? ''), { scriptingEnabled: false });
}

function isElement(node) {
  return Boolean(node && typeof node === 'object' && typeof node.tagName === 'string');
}

function isText(node) {
  return Boolean(node && node.nodeName === '#text');
}

function attr(node, name) {
  if (!isElement(node) || !Array.isArray(node.attrs)) return '';
  const found = node.attrs.find((a) => a.name === name || a.name.toLowerCase() === name);
  return found ? String(found.value ?? '') : '';
}

function findFirst(node, tagName, out = []) {
  if (!node || typeof node !== 'object') return null;
  if (isElement(node) && node.tagName.toLowerCase() === tagName) return node;
  for (const child of node.childNodes || []) {
    const found = findFirst(child, tagName);
    if (found) return found;
  }
  return null;
}

function findAll(node, tagName, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (isElement(node) && node.tagName.toLowerCase() === tagName) out.push(node);
  for (const child of node.childNodes || []) findAll(child, tagName, out);
  return out;
}

function textContentOf(node, skipTags = SKIP_TAGS) {
  if (!node) return '';
  if (isText(node)) return sourceText(node.value || '');
  if (isElement(node)) {
    const tag = node.tagName.toLowerCase();
    if (skipTags.has(tag) || tag === 'rt' || tag === 'rp') return '';
  }
  let out = '';
  for (const child of node.childNodes || []) out += textContentOf(child, skipTags);
  return out;
}

/** Convert a small HTML fragment (metadata description, title, etc.) to clean plain text. */
function htmlToText(html) {
  if (!html) return '';
  const fragment = parse5.parseFragment(String(html), { scriptingEnabled: false });
  return cleanText(textContentOf(fragment));
}

function recordAnchor(el, ctx) {
  if (!isElement(el) || !ctx.anchors) return;
  const id = attr(el, 'id') || attr(el, 'name');
  if (!id) return;
  const key = cleanText(id);
  if (key && !ctx.anchors.has(key)) ctx.anchors.set(key, ctx.out.length);
}

/**
 * Parse one XHTML document into normalized content blocks.
 * Images are emitted as `{ type: 'img', src, alt }`; the EPUB layer resolves
 * them against the archive. Only text and whitelisted block structure survive.
 */
function xhtmlToBlocks(html) {
  const doc = parseXhtml(html);
  const titleEl = findFirst(doc, 'title');
  const docTitle = titleEl ? cleanText(textContentOf(titleEl, new Set())) : '';
  const body = findFirst(doc, 'body') || doc;
  const ctx = { out: [], anchors: new Map() };

  function makeImageBlock(node) {
    const src = attr(node, 'src').trim();
    if (!src) return null;
    return { type: 'img', src, alt: cleanText(attr(node, 'alt')) };
  }

  function collectInline(nodes, targetCtx, parts) {
    for (const node of nodes || []) {
      if (isText(node)) {
        parts.push(sourceText(node.value || ''));
        continue;
      }
      if (!isElement(node)) continue;
      const tag = node.tagName.toLowerCase();
      if (SKIP_TAGS.has(tag) || tag === 'rt' || tag === 'rp') continue;
      recordAnchor(node, targetCtx);
      if (tag === 'br') {
        parts.push('\uE000');
        continue;
      }
      if (tag === 'img') {
        const img = makeImageBlock(node);
        if (img) parts.push({ __img: img });
        continue;
      }
      collectInline(node.childNodes, targetCtx, parts);
    }
  }

  function flushInline(nodes, targetCtx) {
    const parts = [];
    collectInline(nodes, targetCtx, parts);
    let buffer = '';
    const flushText = () => {
      const text = cleanText(buffer);
      buffer = '';
      if (text) targetCtx.out.push({ type: 'p', text });
    };
    for (const part of parts) {
      if (typeof part === 'string') {
        buffer += part;
      } else if (part && part.__img) {
        flushText();
        targetCtx.out.push(part.__img);
      }
    }
    flushText();
  }

  function inlineText(nodes, targetCtx) {
    const parts = [];
    collectInline(nodes, targetCtx, parts);
    return cleanText(parts.filter((p) => typeof p === 'string').join(''));
  }

  function handleBlockquote(node, targetCtx) {
    const base = targetCtx.out.length;
    const sub = { out: [], anchors: new Map() };
    walkContainer(node.childNodes, sub);
    for (const [id, idx] of sub.anchors) {
      if (!targetCtx.anchors.has(id)) targetCtx.anchors.set(id, base + idx);
    }
    for (const block of sub.out) {
      if (block.type === 'img' || block.type === 'hr') {
        targetCtx.out.push(block);
      } else if (block.text) {
        targetCtx.out.push({ type: 'quote', text: block.text });
      }
    }
  }

  function handleList(node, targetCtx) {
    for (const child of node.childNodes || []) {
      if (isElement(child) && child.tagName.toLowerCase() === 'li') {
        recordAnchor(child, targetCtx);
        const base = targetCtx.out.length;
        const sub = { out: [], anchors: new Map() };
        walkContainer(child.childNodes, sub);
        for (const [id, idx] of sub.anchors) {
          if (!targetCtx.anchors.has(id)) targetCtx.anchors.set(id, base + idx);
        }
        for (const block of sub.out) {
          if (block.type === 'img' || block.type === 'hr') targetCtx.out.push(block);
          else if (block.text) targetCtx.out.push({ type: 'p', text: block.text });
        }
      } else if (isElement(child)) {
        handleBlock(child, targetCtx);
      } else if (isText(child) && cleanText(child.value || '')) {
        targetCtx.out.push({ type: 'p', text: cleanText(child.value) });
      }
    }
  }

  function handleTable(node, targetCtx) {
    const rows = findAll(node, 'tr');
    for (const row of rows) {
      const cells = [];
      for (const cell of row.childNodes || []) {
        if (!isElement(cell)) continue;
        const tag = cell.tagName.toLowerCase();
        if (tag !== 'td' && tag !== 'th') continue;
        const text = cleanText(textContentOf(cell));
        if (text) cells.push(text);
      }
      if (cells.length) targetCtx.out.push({ type: 'p', text: cells.join(' ') });
    }
  }

  function handleBlock(node, targetCtx) {
    if (!isElement(node)) return;
    const tag = node.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) return;
    recordAnchor(node, targetCtx);

    if (tag === 'hr') {
      targetCtx.out.push({ type: 'hr' });
      return;
    }
    if (tag === 'img') {
      const img = makeImageBlock(node);
      if (img) targetCtx.out.push(img);
      return;
    }
    if (/^h[1-6]$/.test(tag)) {
      const text = inlineText(node.childNodes, targetCtx);
      if (text) targetCtx.out.push({ type: 'h', level: Number(tag[1]), text });
      return;
    }
    if (tag === 'p' || tag === 'dt' || tag === 'dd' || tag === 'figcaption' || tag === 'summary') {
      flushInline(node.childNodes, targetCtx);
      return;
    }
    if (tag === 'blockquote') {
      handleBlockquote(node, targetCtx);
      return;
    }
    if (tag === 'ul' || tag === 'ol') {
      handleList(node, targetCtx);
      return;
    }
    if (tag === 'table') {
      handleTable(node, targetCtx);
      return;
    }
    if (tag === 'li') {
      flushInline(node.childNodes, targetCtx);
      return;
    }
    if (tag === 'pre') {
      const text = cleanText(textContentOf(node));
      if (text) targetCtx.out.push({ type: 'p', text });
      return;
    }
    // Generic block containers (div/section/figure/...): process children in order.
    walkContainer(node.childNodes, targetCtx);
  }

  function walkContainer(nodes, targetCtx) {
    let inlineRun = [];
    const flushRun = () => {
      if (!inlineRun.length) return;
      flushInline(inlineRun, targetCtx);
      inlineRun = [];
    };
    for (const node of nodes || []) {
      if (isElement(node) && BLOCK_TAGS.has(node.tagName.toLowerCase())) {
        flushRun();
        handleBlock(node, targetCtx);
      } else {
        inlineRun.push(node);
      }
    }
    flushRun();
  }

  walkContainer(body.childNodes, ctx);
  return { title: docTitle, blocks: ctx.out, anchors: ctx.anchors };
}

module.exports = {
  cleanText,
  parseXhtml,
  htmlToText,
  xhtmlToBlocks,
  textContentOf,
  findFirst,
  findAll,
  attr,
};
