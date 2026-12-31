'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const { XMLParser } = require('fast-xml-parser');
const parse5 = require('parse5');
const { imageSize } = require('image-size');
const { openZip, normalizeZipName } = require('./zip.cjs');
const { cleanText, htmlToText, xhtmlToBlocks, textContentOf } = require('./html.cjs');

const EPUB_PARSER_VERSION = 1;
const MAX_FILE_SIZE = 250 * 1024 * 1024;
const ALLOWED_IMG_EXT = { jpg: 'jpg', jpeg: 'jpg', png: 'png', webp: 'webp', gif: 'gif', bmp: 'bmp' };
const IMG_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
  processEntities: {
    enabled: true,
    maxEntitySize: 4096,
    maxExpansionDepth: 8,
    maxTotalExpansions: 5000,
    maxExpandedLength: 200000,
    maxEntityCount: 100,
  },
});

function toArray(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function decodeSafe(value) {
  try { return decodeURIComponent(value); } catch (_) { return value; }
}

function decodeBytes(buf) {
  if (!buf || !buf.length) return '';
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3)).replace(/^\ufeff/, '');
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2)).replace(/^\ufeff/, '');
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2)).replace(/^\ufeff/, '');
  }
  const head = bytes.subarray(0, Math.min(bytes.length, 512)).toString('latin1');
  const declared = /<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(head);
  if (declared) {
    const enc = declared[1].trim().toLowerCase();
    try {
      return new TextDecoder(enc, { fatal: false }).decode(bytes).replace(/^\ufeff/, '');
    } catch (_) { /* fall through */ }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\ufeff/, '');
  } catch (_) { /* fall through */ }
  try {
    return new TextDecoder('gb18030', { fatal: false }).decode(bytes).replace(/^\ufeff/, '');
  } catch (_) {
    return bytes.toString('utf8').replace(/^\ufeff/, '');
  }
}

function parseXmlBuffer(buf) {
  const text = decodeBytes(buf).trim();
  if (!text) throw new Error('EPUB 内部 XML 文件为空');
  try {
    return xmlParser.parse(text);
  } catch (_) {
    throw new Error('EPUB 内部 XML 文件格式无效');
  }
}

function xmlAttr(node, name) {
  if (!node || typeof node !== 'object') return '';
  const value = node[`@_${name}`];
  return value == null ? '' : String(value);
}

function htmlAttr(node, name) {
  if (!node || !Array.isArray(node.attrs)) return '';
  const found = node.attrs.find((a) => a.name === name || a.name.toLowerCase() === name);
  return found ? String(found.value || '') : '';
}

function xmlText(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return cleanText(String(node));
  if (Array.isArray(node)) return cleanText(node.map(xmlText).filter(Boolean).join(' / '));
  if (typeof node === 'object') {
    if ('#text' in node) return cleanText(String(node['#text'] ?? ''));
    let out = '';
    for (const [key, value] of Object.entries(node)) {
      if (key.startsWith('@_') || key === '#text') continue;
      const part = xmlText(value);
      if (part) out += ` ${part}`;
    }
    return cleanText(out);
  }
  return '';
}

function resolveZipPath(baseFile, href) {
  if (typeof href !== 'string') return null;
  let value = href.trim();
  if (!value || value.startsWith('#')) return null;
  value = value.split('#')[0].split('?')[0];
  if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//') || value.startsWith('/')) return null;
  const decoded = decodeSafe(value).replace(/\\/g, '/');
  const dir = path.posix.dirname(baseFile || '');
  const parts = dir && dir !== '.' ? dir.split('/') : [];
  for (const segment of decoded.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  if (!parts.length) return null;
  try {
    return normalizeZipName(parts.join('/'));
  } catch (_) {
    return null;
  }
}

function parseTocHref(baseFile, href) {
  if (typeof href !== 'string') return null;
  const value = href.trim();
  if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) return null;
  const hash = value.indexOf('#');
  const pathPart = hash >= 0 ? value.slice(0, hash) : value;
  const fragmentRaw = hash >= 0 ? value.slice(hash + 1) : '';
  const fragment = fragmentRaw ? decodeSafe(fragmentRaw) : '';
  const filePath = pathPart ? resolveZipPath(baseFile, pathPart) : baseFile;
  if (!filePath) return null;
  return { path: filePath, fragment };
}

function isHtmlItem(item) {
  const media = String(item.mediaType || '').toLowerCase();
  return media === 'application/xhtml+xml' || media === 'text/html' || /\.(xhtml|html|htm)$/i.test(item.path || '');
}

function findElements(node, tagName, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (typeof node.tagName === 'string' && node.tagName.toLowerCase() === tagName) out.push(node);
  for (const child of node.childNodes || []) findElements(child, tagName, out);
  return out;
}

function extractNavToc(html, navPath) {
  const doc = parse5.parse(String(html || ''), { scriptingEnabled: false });
  const navs = findElements(doc, 'nav');
  if (!navs.length) return [];
  const chosen = navs.find((nav) => /(^|\s)toc(\s|$)/i.test(htmlAttr(nav, 'epub:type')))
    || navs.find((nav) => /doc-toc/i.test(htmlAttr(nav, 'role')))
    || navs[0];
  const out = [];
  const walk = (node) => {
    for (const child of node.childNodes || []) {
      if (!child || typeof child.tagName !== 'string') continue;
      const tag = child.tagName.toLowerCase();
      if (tag === 'a') {
        const href = htmlAttr(child, 'href');
        const title = cleanText(textContentOf(child));
        const parsed = href ? parseTocHref(navPath, href) : null;
        if (parsed && title) out.push({ title, path: parsed.path, fragment: parsed.fragment });
      } else {
        walk(child);
      }
    }
  };
  walk(chosen);
  return out;
}

function extractNcxToc(xmlDoc, ncxPath) {
  const navMap = xmlDoc && xmlDoc.ncx && xmlDoc.ncx.navMap;
  const out = [];
  const walk = (points) => {
    for (const point of toArray(points)) {
      if (!point || typeof point !== 'object') continue;
      const title = xmlText(point.navLabel && point.navLabel.text) || xmlText(point.navLabel);
      const src = xmlAttr(point.content, 'src');
      const parsed = src ? parseTocHref(ncxPath, src) : null;
      if (parsed && title) out.push({ title, path: parsed.path, fragment: parsed.fragment });
      if (point.navPoint) walk(point.navPoint);
    }
  };
  walk(navMap && navMap.navPoint);
  return out;
}

function isFontCrypto(algorithm, uri, manifestItems, opfPath) {
  if (/idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/i.test(algorithm)) return true;
  const raw = String(uri || '').split('#')[0];
  if (!raw) return false;
  const rootPath = normalizeZipName(decodeSafe(raw));
  const opfRelPath = resolveZipPath(opfPath, raw);
  const item = manifestItems.find((it) => it.path && (it.path === rootPath || it.path === opfRelPath));
  if (item) {
    const media = String(item.mediaType || '').toLowerCase();
    if (/^(font\/|application\/(x-)?font|application\/vnd\.ms-opentype|application\/font)/i.test(media)) return true;
  }
  return /\.(ttf|otf|woff2?|ttc|eot)$/i.test(raw);
}

async function checkEncryption(zip, manifestItems, opfPath) {
  if (!zip.has('META-INF/encryption.xml')) return;
  let parsed;
  try {
    parsed = parseXmlBuffer(await zip.read('META-INF/encryption.xml'));
  } catch (_) {
    throw new Error('该 EPUB 的加密信息无法解析，暂不支持打开');
  }
  const encrypted = toArray(parsed && parsed.encryption && parsed.encryption.EncryptedData);
  for (const entry of encrypted) {
    if (!entry || typeof entry !== 'object') continue;
    const algorithm = xmlAttr(entry.EncryptionMethod, 'Algorithm');
    const cipherRef = entry.CipherData && entry.CipherData.CipherReference;
    const uri = xmlAttr(cipherRef, 'URI');
    if (!isFontCrypto(algorithm, uri, manifestItems, opfPath)) {
      throw new Error('该 EPUB 受 DRM 或内容加密保护，暂不支持打开');
    }
  }
}

function assertReflowable(pkg, spine) {
  const metas = toArray(pkg && pkg.metadata && pkg.metadata.meta);
  for (const meta of metas) {
    if (!meta || typeof meta !== 'object') continue;
    const prop = (xmlAttr(meta, 'property') || xmlAttr(meta, 'name')).trim().toLowerCase();
    const value = (xmlAttr(meta, 'content') || xmlText(meta)).trim().toLowerCase();
    if (prop === 'rendition:layout' && value === 'pre-paginated') {
      throw new Error('该 EPUB 为固定版式（如漫画或杂志），暂不支持打开');
    }
    if ((prop === 'fixed-layout' || prop === 'book-type') && /^(true|comic|manga)$/i.test(value)) {
      throw new Error('该 EPUB 为固定版式（如漫画或杂志），暂不支持打开');
    }
  }
  for (const itemref of spine) {
    const props = String(itemref.properties || '');
    if (/rendition:layout-pre-paginated/i.test(props)) {
      throw new Error('该 EPUB 为固定版式（如漫画或杂志），暂不支持打开');
    }
  }
}

function countChars(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

async function parseEpub(filePath) {
  const stat = require('node:fs').statSync(filePath);
  if (stat.size > MAX_FILE_SIZE) throw new Error('EPUB 文件过大（超过 250 MB）');
  if (stat.size === 0) throw new Error('EPUB 文件是空的');

  const zip = await openZip(filePath);
  try {
    const containerBuf = await zip.read('META-INF/container.xml');
    if (!containerBuf) throw new Error('不是有效的 EPUB：缺少 META-INF/container.xml');
    const containerDoc = parseXmlBuffer(containerBuf);
    const rootfiles = toArray(containerDoc && containerDoc.container && containerDoc.container.rootfiles && containerDoc.container.rootfiles.rootfile);
    const opfRaw = rootfiles.map((r) => xmlAttr(r, 'full-path')).find(Boolean);
    if (!opfRaw) throw new Error('不是有效的 EPUB：找不到 OPF 清单');
    const opfPath = normalizeZipName(decodeSafe(opfRaw));
    if (!opfPath) throw new Error('不是有效的 EPUB：OPF 路径无效');
    const opfBuf = await zip.read(opfPath);
    if (!opfBuf) throw new Error('不是有效的 EPUB：OPF 清单不存在');
    const opfDoc = parseXmlBuffer(opfBuf);
    const pkg = opfDoc && opfDoc.package;
    if (!pkg) throw new Error('EPUB 的 OPF 清单格式无效');

    const metadata = pkg.metadata || {};
    const manifestItems = toArray(pkg.manifest && pkg.manifest.item).map((item) => {
      const rawHref = xmlAttr(item, 'href');
      return {
        id: xmlAttr(item, 'id'),
        href: rawHref,
        mediaType: xmlAttr(item, 'media-type'),
        properties: xmlAttr(item, 'properties'),
        path: resolveZipPath(opfPath, rawHref),
      };
    }).filter((item) => item.id && item.path);
    const manifestById = new Map(manifestItems.map((item) => [item.id, item]));

    const spineRaw = toArray(pkg.spine && pkg.spine.itemref);
    assertReflowable(pkg, spineRaw);
    await checkEncryption(zip, manifestItems, opfPath);

    let baseName = path.basename(filePath).replace(/\.epub$/i, '');
    let title = xmlText(metadata.title) || baseName || '未命名';
    const author = xmlText(metadata.creator) || '佚名';
    const description = htmlToText(xmlText(metadata.description));

    // --- Table of contents: EPUB3 nav -> EPUB2 NCX ------------------------
    let toc = [];
    const navItem = manifestItems.find((item) => item.properties.split(/\s+/).includes('nav'));
    if (navItem && zip.has(navItem.path)) {
      try {
        toc = extractNavToc(decodeBytes(await zip.read(navItem.path)), navItem.path);
      } catch (_) { toc = []; }
    }
    if (!toc.length) {
      let ncxPath = null;
      const ncxItem = manifestItems.find((item) => item.mediaType.toLowerCase() === 'application/x-dtbncx+xml');
      if (ncxItem) ncxPath = ncxItem.path;
      if (!ncxPath) {
        const tocId = xmlAttr(pkg.spine, 'toc');
        const tocItem = manifestById.get(tocId);
        if (tocItem) ncxPath = tocItem.path;
      }
      if (ncxPath && zip.has(ncxPath)) {
        try {
          toc = extractNcxToc(parseXmlBuffer(await zip.read(ncxPath)), ncxPath);
        } catch (_) { toc = []; }
      }
    }

    const tocByDoc = new Map();
    for (const entry of toc) {
      if (!entry || !entry.path) continue;
      if (!tocByDoc.has(entry.path)) tocByDoc.set(entry.path, []);
      tocByDoc.get(entry.path).push(entry);
    }

    const guideSkip = new Set();
    for (const ref of toArray(pkg.guide && pkg.guide.reference)) {
      const type = xmlAttr(ref, 'type').toLowerCase();
      const href = xmlAttr(ref, 'href');
      if (!href || !['cover', 'toc', 'copyright-page'].includes(type)) continue;
      const target = resolveZipPath(opfPath, href);
      if (target) guideSkip.add(target);
    }

    // --- Spine documents ---------------------------------------------------
    const allSpineItems = [];
    for (const itemref of spineRaw) {
      const item = manifestById.get(xmlAttr(itemref, 'idref'));
      if (!item || !item.path || !isHtmlItem(item)) continue;
      if (item.properties.split(/\s+/).includes('nav')) continue;
      if (!zip.has(item.path)) continue;
      allSpineItems.push({ item, linear: xmlAttr(itemref, 'linear') || 'yes', properties: xmlAttr(itemref, 'properties') });
    }
    let spineItems = allSpineItems.filter((sp) => sp.linear !== 'no');
    if (!spineItems.length) spineItems = allSpineItems;

    const imageCache = new Map();
    const assetBuffers = new Map();

    async function loadImage(zipPath) {
      if (!zipPath || !zip.has(zipPath)) return null;
      if (imageCache.has(zipPath)) return imageCache.get(zipPath);
      const promise = (async () => {
        let buf;
        try { buf = await zip.read(zipPath); } catch (_) { return null; }
        if (!buf || !buf.length) return null;
        let info;
        try { info = imageSize(buf); } catch (_) { return null; }
        const declared = String(info.type || '').toLowerCase();
        const ext = ALLOWED_IMG_EXT[declared];
        if (!ext || !info.width || !info.height) return null;
        const hash = crypto.createHash('sha1').update(buf).digest('hex');
        const asset = `${hash}.${ext}`;
        if (!assetBuffers.has(asset)) assetBuffers.set(asset, buf);
        return { asset, width: Math.round(info.width), height: Math.round(info.height), ext };
      })();
      imageCache.set(zipPath, promise);
      return promise;
    }

    async function resolveDocImages(blocks, docPath) {
      for (const block of blocks) {
        if (block.type !== 'img') continue;
        const target = resolveZipPath(docPath, block.src);
        const info = target ? await loadImage(target) : null;
        delete block.src;
        if (!info) {
          block.type = 'skip';
        } else {
          block.asset = info.asset;
          block.width = info.width;
          block.height = info.height;
        }
      }
    }

    const parsedByPath = new Map();
    for (const sp of spineItems) {
      const docPath = sp.item.path;
      if (guideSkip.has(docPath) && !tocByDoc.has(docPath)) continue;
      let html = '';
      try {
        html = decodeBytes(await zip.read(docPath));
      } catch (_) {
        continue;
      }
      if (!html.trim()) continue;
      let parsed;
      try {
        parsed = xhtmlToBlocks(html);
      } catch (_) {
        continue;
      }
      await resolveDocImages(parsed.blocks, docPath);
      if (!parsed.blocks.length) continue;
      parsedByPath.set(docPath, { path: docPath, title: parsed.title, blocks: parsed.blocks, anchors: parsed.anchors });
    }

    // --- Build logical chapters -------------------------------------------
    const chapters = [];

    function addChapter(rawTitle, slice, fallbackTitle) {
      let blocks = slice.filter((b) => b && b.type !== 'skip').filter((b) => {
        if (b.type === 'img' || b.type === 'hr') return true;
        return Boolean(b.text && cleanText(b.text));
      });
      if (!blocks.length) return;
      let titleText = cleanText(rawTitle || '');
      if (!titleText) {
        const heading = blocks.find((b) => b.type === 'h' && b.text);
        titleText = cleanText((heading && heading.text) || fallbackTitle || '');
      }
      if (!titleText) titleText = `第 ${chapters.length + 1} 章`;
      // Drop a repeated chapter heading near the start, even when an
      // illustration precedes it (common in Chinese web-novel EPUBs).
      const firstTextIndex = blocks.findIndex((b) => b.type !== 'img' && b.type !== 'hr');
      if (firstTextIndex !== -1 && blocks[firstTextIndex].type === 'h') {
        const headingText = cleanText(blocks[firstTextIndex].text);
        const normTitle = cleanText(titleText);
        if (headingText && (headingText === normTitle || normTitle.includes(headingText) || headingText.includes(normTitle))) {
          blocks = blocks.filter((_, index) => index !== firstTextIndex);
        }
      }
      if (!blocks.length) return;
      const charCount = blocks.reduce((sum, b) => sum + (b.type === 'img' || b.type === 'hr' ? 0 : countChars(b.text)), 0);
      if (charCount === 0 && !blocks.some((b) => b.type === 'img')) return;
      chapters.push({ id: `c${chapters.length}`, title: titleText, blocks, charCount });
    }

    for (const sp of spineItems) {
      const doc = parsedByPath.get(sp.item.path);
      if (!doc) continue;
      const entries = (tocByDoc.get(doc.path) || []).filter((e) => e.path === doc.path);
      if (entries.length) {
        const mapped = entries.map((entry, order) => {
          let start = 0;
          if (entry.fragment) {
            start = doc.anchors.has(entry.fragment) ? doc.anchors.get(entry.fragment) : 0;
          }
          start = Math.max(0, Math.min(doc.blocks.length, start));
          return { start, title: entry.title, order, hasFragment: Boolean(entry.fragment) };
        }).sort((a, b) => a.start - b.start || a.order - b.order);

        // Group identical start positions: prefer an entry with a fragment,
        // otherwise the earliest TOC item in document order.
        const unique = [];
        for (const item of mapped) {
          const last = unique[unique.length - 1];
          if (last && last.start === item.start) {
            if (!last.hasFragment && item.hasFragment) unique[unique.length - 1] = item;
          } else {
            unique.push(item);
          }
        }
        if (unique.length && unique[0].start > 0) {
          const leading = doc.blocks.slice(0, unique[0].start);
          const hasLeadingText = leading.some((b) => b && b.type !== 'img' && b.type !== 'hr'
            && b.type !== 'skip' && b.text && b.text.trim());
          if (hasLeadingText) {
            unique.unshift({ start: 0, title: unique[0].title, order: -1, hasFragment: false });
          } else {
            // Only illustrations/dividers precede the first TOC anchor: keep
            // them with the chapter instead of creating an image-only chapter.
            unique[0].start = 0;
          }
        }
        for (let i = 0; i < unique.length; i += 1) {
          const start = unique[i].start;
          const end = i + 1 < unique.length ? unique[i + 1].start : doc.blocks.length;
          addChapter(unique[i].title, doc.blocks.slice(start, end), doc.title);
        }
      } else {
        addChapter('', doc.blocks.slice(), doc.title);
      }
    }

    if (!chapters.length) throw new Error('EPUB 中没有可阅读的正文内容');
    const offsets = [];
    let totalChars = 0;
    for (let i = 0; i < chapters.length; i += 1) {
      chapters[i].id = `c${i}`;
      offsets.push(totalChars);
      totalChars += chapters[i].charCount;
    }
    if (totalChars === 0) throw new Error('EPUB 中没有可阅读的正文内容');

    // --- Cover -------------------------------------------------------------
    let cover = null;
    let coverItem = manifestItems.find((item) => item.properties.split(/\s+/).includes('cover-image'));
    if (!coverItem) {
      const metas = toArray(metadata.meta);
      const coverMeta = metas.find((m) => /^cover$/i.test(xmlAttr(m, 'name')));
      if (coverMeta) coverItem = manifestById.get(xmlAttr(coverMeta, 'content'));
    }
    if (!coverItem) {
      const guideCover = toArray(pkg.guide && pkg.guide.reference).find((r) => /^cover$/i.test(xmlAttr(r, 'type')));
      if (guideCover) {
        const href = xmlAttr(guideCover, 'href');
        const guidePath = resolveZipPath(opfPath, href);
        if (guidePath) {
          const item = manifestItems.find((it) => it.path === guidePath);
          const media = item ? String(item.mediaType || '').toLowerCase() : '';
          if (item && media.startsWith('image/')) coverItem = item;
          else if (/\.(jpe?g|png|webp|gif|bmp)$/i.test(guidePath)) coverItem = { path: guidePath };
          else if (item && isHtmlItem(item)) {
            // Cover page wrapping a single image: use its first local image,
            // including SVG wrappers such as <svg><image xlink:href="..."/>.
            try {
              const rawCover = decodeBytes(await zip.read(item.path));
              const coverDoc = xhtmlToBlocks(rawCover);
              const firstImg = coverDoc.blocks.find((b) => b.type === 'img');
              let imgPath = firstImg ? resolveZipPath(item.path, firstImg.src) : null;
              if (!imgPath) {
                const match = /<image\b[^>]*\b(?:xlink:href|href)\s*=\s*["']([^"']+)["']/i.exec(rawCover)
                  || /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i.exec(rawCover);
                if (match) imgPath = resolveZipPath(item.path, match[1]);
              }
              if (imgPath) coverItem = { path: imgPath };
            } catch (_) { /* no cover */ }
          }
        }
      }
    }
    if (coverItem && coverItem.path) {
      const info = await loadImage(coverItem.path);
      if (info) {
        cover = {
          file: `cover.${info.ext}`,
          ext: info.ext,
          width: info.width,
          height: info.height,
          data: assetBuffers.get(info.asset),
        };
      }
    }

    const document = {
      parserVersion: EPUB_PARSER_VERSION,
      format: 'epub',
      title,
      author,
      description,
      chapters,
      offsets,
      totalChars,
      cover: cover ? { file: cover.file, width: cover.width, height: cover.height } : null,
    };

    return {
      document,
      assets: assetBuffers,
      cover,
    };
  } finally {
    try { zip.close(); } catch (_) { /* ignore */ }
  }
}

module.exports = {
  EPUB_PARSER_VERSION,
  MAX_FILE_SIZE,
  IMG_MIME,
  parseEpub,
};
