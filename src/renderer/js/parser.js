import { clamp, countChars } from './util.js';

const CN_NUM = '零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟';
const SPECIAL_HEADINGS = '序章|序言|序幕|楔子|引子|引言|前言|后记|尾声|终章|完结感言|上架感言|番外(?:篇)?';

const HEADING_RE = new RegExp(
  '^(?:正文[\\s\\u3000:：]*)?(?:'
  + `第[${CN_NUM}\\d０-９]{1,12}[章节回卷部篇集话幕]`
  + `|卷[${CN_NUM}\\d０-９]{1,6}`
  + `|${SPECIAL_HEADINGS}`
  + '|Chapter\\s+(?:[0-9]{1,4}|[IVXLCDM]{1,8}|[ivxlcdm]{1,8})'
  + ')(?:[\\s\\u3000:：、.．·\\-—–]{0,3}.{0,34})?$',
);

const HEADING_START_RE = new RegExp(
  '^(?:正文[\\s\\u3000:：]*)?(?:'
  + `第[${CN_NUM}\\d０-９]{1,12}[章节回卷部篇集话幕]`
  + `|卷[${CN_NUM}\\d０-９]{1,6}`
  + `|${SPECIAL_HEADINGS}`
  + '|Chapter\\s+(?:[0-9]{1,4}|[IVXLCDM]{1,8}|[ivxlcdm]{1,8})'
  + ')',
);

/**
 * Returns a cleaned chapter heading if the line looks like one, otherwise null.
 */
export function matchHeadingLine(raw) {
  let line = String(raw ?? '')
    .replace(/^[\s\u3000]+|[\s\u3000]+$/g, '')
    .replace(/[ \t\u3000]+/g, ' ');
  if (!line || line.length > 44) return null;
  if (!HEADING_START_RE.test(line)) return null;
  if (!HEADING_RE.test(line)) return null;
  if (/[:：\-—–]$/.test(line)) return null;
  if (/[！？!?]$/.test(line) && line.length > 30) return null;

  // Real chapter titles may contain commas, exclamation marks and full stops
  // ("第五章 有枕头了，就该睡觉了", "第三百四十五章 再等等我。").
  // Only inspect the part directly after the "第…章" style prefix so that words
  // like "说话啊" inside a title are never mistaken for a sentence.
  const prefixMatch = line.match(HEADING_START_RE);
  const rest = line.slice(prefixMatch ? prefixMatch[0].length : 0);
  if (rest) {
    const hasSeparator = /^[\s\u3000:：、.．·\-—–]/.test(rest);
    if (!hasSeparator) {
      // "第一章的内容……" / "第一章，后来……" are sentences, not headings.
      if (/^[的了吗呢吧啊是有在]/.test(rest)) return null;
      if (/[，。；,;！？!?]/.test(rest)) return null;
      // "第一节下课" (a school period) is not a chapter heading.
      if (/^第.*节/.test(line) && /^[课节堂]/.test(rest)) return null;
    }
  }
  line = line.replace(/\s*([：:])\s*/g, '$1');
  return line;
}

function cleanAuthor(raw) {
  let author = String(raw ?? '').trim();
  author = author.replace(/^(?:作\s*者|著\s*者)\s*[:：]?\s*/i, '');
  author = author.replace(/[\s\u3000]+(?:著|作品)$/u, '');
  author = author.replace(/[（(【\[].*?[）)】\]]/g, '').trim();
  author = author.replace(/[。，,；;]+$/g, '').trim();
  if (!author || author.length > 36) return '';
  if (/^(?:全本|完结|精校版?|完整版|txt|小说|全集|未删减|最新章节)$/i.test(author)) return '';
  return author;
}

function stripNoiseTags(name) {
  return String(name ?? '')
    .replace(/[\[【(（][^\]】)）]{0,20}(?:精校|全本|完结|校对|txt|全集|未删减|完整|番外|最新|译|著|出版)[^\]】)）]{0,20}[\]】)）]/gi, ' ')
    .replace(/[\[【][^\]】]{0,24}[\]】]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractBookInfo(fileName, rawText = '') {
  const base = String(fileName || '').replace(/\.[^.]+$/, '').trim();
  let title = '';
  let author = '';

  const bracketTitle = base.match(/《([^》]{1,80})》/);
  if (bracketTitle) title = bracketTitle[1].trim();

  const authorInName = base.match(/(?:作\s*者|著\s*者)\s*[:：]?\s*([^（）()\[\]【】\s]+)/)
    || base.match(/[》\s]\s*by\s+([^\s（(【[]+)/i)
    || base.match(/^\s*([^《\s]{1,24})\s*著\s*$/);
  if (authorInName) author = cleanAuthor(authorInName[1]);

  // Peek at the first lines of the file for title / author hints.
  const headLines = String(rawText || '').slice(0, 4000).split('\n').slice(0, 16)
    .map((l) => l.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '')).filter(Boolean);

  let authorLineIdx = -1;
  if (!author) {
    for (let i = 0; i < headLines.length; i += 1) {
      const m = headLines[i].match(/^作\s*者\s*[:：]\s*(.{1,30})$/);
      if (m) {
        author = cleanAuthor(m[1]);
        if (author) { authorLineIdx = i; break; }
      }
    }
  }
  if (!author) {
    for (let i = 0; i < headLines.length; i += 1) {
      const m = headLines[i].match(/^(.{1,12})\s+著$/);
      if (m) {
        author = cleanAuthor(m[1]);
        if (author) { authorLineIdx = i; break; }
      }
    }
  }

  // Title hints from the head of the file.
  let headTitle = '';
  let headTitleExplicit = false;
  for (let i = 0; i < Math.min(headLines.length, 7); i += 1) {
    const line = headLines[i];
    const m = line.match(/^《([^》]{1,40})》/) || line.match(/^书\s*名\s*[:：]\s*(.{1,40})$/);
    if (m) { headTitle = m[1].trim(); headTitleExplicit = true; break; }
  }
  if (!headTitle && authorLineIdx > 0) {
    // Many TXT files put the title on the line right before "作者：…".
    const candidate = headLines[authorLineIdx - 1].replace(/^《|》$/g, '').trim();
    const looksClean = candidate.length >= 2 && candidate.length <= 48
      && !/^(?:简介|内容简介|目录|声明|前言|序|楔子)/.test(candidate)
      && !/公众号|免费|资源|版权|仅供|免责|本书|作品|http|www\./i.test(candidate)
      && !/[。；;，,]$/.test(candidate);
    if (looksClean) headTitle = candidate;
  }

  const fallbackBase = stripNoiseTags(base)
    .replace(/《|》/g, '')
    .replace(/(?:作\s*者|著\s*者)\s*[:：]?\s*.*$/i, '')
    .replace(/\s*by\s+.*$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!title) {
    const matchingName = Boolean(fallbackBase) && (fallbackBase === headTitle
      || fallbackBase.startsWith(headTitle) || headTitle.startsWith(fallbackBase)
      || headTitle.includes(fallbackBase));
    if (headTitle && (headTitleExplicit || matchingName || !fallbackBase)) {
      // Prefer the title printed inside the book: filenames are often random
      // download names, truncated, or carry extra volume markers such as "卷三第".
      title = headTitle;
    } else {
      title = fallbackBase;
    }
  }
  if (!title) title = '未命名';
  if (!author) {
    const fromTitle = title.match(/\s*(?:作\s*者|著\s*者)\s*[:：]\s*(.+)$/);
    if (fromTitle) {
      author = cleanAuthor(fromTitle[1]);
      title = title.replace(fromTitle[0], '').trim() || '未命名';
    }
  }
  return { title: title.slice(0, 80), author: author || '佚名' };
}

function joinWrapped(left, right) {
  if (!left) return right;
  if (/[A-Za-z0-9,.;:]$/.test(left) && /^[A-Za-z0-9]/.test(right)) return `${left} ${right}`;
  return left + right;
}

function cleanParagraph(text) {
  return String(text ?? '')
    .replace(/\u00ad/g, '')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[\t\u3000 ]+/g, ' ')
    .replace(/^ +| +$/g, '')
    .trim();
}

/**
 * Turns raw chapter lines into readable paragraphs.
 * Handles both "indented first line" Chinese TXT layout and blank-line separated text,
 * as well as hard-wrapped files without blank lines.
 */
export function buildParagraphsFromLines(inputLines) {
  const raw = (inputLines || []).map((l) => String(l).replace(/\r$/, ''));
  const nonEmpty = raw.filter((l) => l.replace(/[\s\u3000]/g, '').length > 0);
  if (!nonEmpty.length) return [];

  const indentedCount = nonEmpty.filter((l) => /^(?:\u3000+|[ \t]{2,})/.test(l)).length;
  const indentedStyle = indentedCount / nonEmpty.length >= 0.16;
  const paragraphs = [];

  if (indentedStyle) {
    let current = '';
    for (const line of raw) {
      const trimmed = line.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
      if (!trimmed) {
        if (current) { paragraphs.push(current); current = ''; }
        continue;
      }
      const indentMatch = line.match(/^(?:\u3000+|[ \t]+)/);
      const isIndented = Boolean(indentMatch) && (/^\u3000/.test(indentMatch[0]) || indentMatch[0].length >= 2);
      if (isIndented || !current) {
        if (current) paragraphs.push(current);
        current = trimmed;
      } else {
        current = joinWrapped(current, trimmed);
      }
    }
    if (current) paragraphs.push(current);
  } else {
    const hasBlankLine = raw.some((l) => !l.trim());
    const lengths = nonEmpty.map((l) => l.trim().length);
    const avgLen = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const looksHardWrapped = !hasBlankLine && nonEmpty.length >= 6
      && avgLen >= 18 && lengths.every((n) => n >= 12 && n <= 64);

    if (looksHardWrapped) {
      let current = '';
      for (const line of nonEmpty) {
        const t = line.trim();
        current = joinWrapped(current, t);
        if (/[。！？…”」』]$/.test(t)) {
          paragraphs.push(current);
          current = '';
        }
      }
      if (current) paragraphs.push(current);
    } else {
      for (const line of raw) {
        const t = line.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
        if (t) paragraphs.push(t);
      }
    }
  }

  return paragraphs.map(cleanParagraph).filter(Boolean);
}

function looksLikeMetadata(paragraphs, info) {
  if (!paragraphs.length) return true;
  if (paragraphs.length > 2) return false;
  const compact = paragraphs.join(' ').replace(/\s+/g, ' ').trim();
  if (compact.length > 60) return false;
  if (compact.replace(/\s/g, '') === info.title.replace(/\s/g, '')) return true;
  return /作者|著|出版|整理|录入|校对|TXT|txt|小说|简介|目录/.test(compact)
    || (compact.includes(info.title) && compact.length <= 40);
}

const SYNOPSIS_NOISE_RE = /公众号|免费资源|仅供学习|版权归|请购买正版|感谢您对作者|https?:\/\/|www\.|关注.*获取/i;

/**
 * Many Chinese TXT files start with ads / title / author / "简介：…" before
 * chapter one. Extract the synopsis as its own "简介" chapter and drop the
 * site stamps so the book opens on something readable.
 */
function extractSynopsis(preambleLines) {
  for (let i = 0; i < preambleLines.length; i += 1) {
    const line = String(preambleLines[i]).replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
    const m = line.match(/^(?:内容)?简\s*介\s*[:：]?\s*(.*)$/);
    if (!m) continue;
    const rest = [];
    if (m[1].trim()) rest.push(m[1].trim());
    for (let j = i + 1; j < preambleLines.length; j += 1) {
      const s = String(preambleLines[j]).trim();
      if (/^(?:作\s*者\s*[:：]|第[零〇一二三四五六七八九十百千万两\d０-９]{1,12}[卷部])/.test(s)) break;
      rest.push(preambleLines[j]);
    }
    const cleaned = buildParagraphsFromLines(rest).filter((p) => !SYNOPSIS_NOISE_RE.test(p));
    if (cleaned.length) return cleaned;
  }
  return null;
}

function fallbackChapters(paras) {
  const TARGET = 4200;
  const chunks = [];
  let current = [];
  let size = 0;
  for (const p of paras) {
    if (current.length && size + p.length > TARGET) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(p);
    size += p.length;
  }
  if (current.length) chunks.push(current);
  if (!chunks.length) return [];
  if (chunks.length === 1) return [{ title: '正文', paragraphs: chunks[0] }];
  return chunks.map((paragraphs, i) => ({ title: `第 ${i + 1} 节`, paragraphs }));
}

/**
 * Parse raw novel text into metadata and chapters.
 * @param {string} rawText
 * @param {string} fileName
 */
export function parseNovel(rawText, fileName = '未命名.txt') {
  const text = String(rawText ?? '').replace(/\r\n?/g, '\n');
  const info = extractBookInfo(fileName, text);
  const lines = text.split('\n');
  const sections = [];
  let current = { title: null, lines: [] };

  for (const line of lines) {
    const heading = matchHeadingLine(line);
    if (heading) {
      sections.push(current);
      current = { title: heading, lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  sections.push(current);

  const titledSections = [];
  for (let i = 1; i < sections.length; i += 1) {
    const section = sections[i];
    const paras = buildParagraphsFromLines(section.lines);
    if (!paras.length) continue; // headings with no body (e.g. a table-of-contents block)
    titledSections.push({ title: section.title, paragraphs: paras });
  }

  let chapters = [];
  let hasHeadingChapters = false;
  if (titledSections.length) {
    hasHeadingChapters = true;
    const synopsis = extractSynopsis(sections[0].lines);
    if (synopsis) {
      chapters.push({ title: '简介', paragraphs: synopsis, preamble: true });
    } else {
      const preambleParas = buildParagraphsFromLines(sections[0].lines);
      if (preambleParas.length && !looksLikeMetadata(preambleParas, info)) {
        chapters.push({ title: '卷首', paragraphs: preambleParas, preamble: true });
      }
    }
    chapters.push(...titledSections);
  } else {
    // No usable headings at all: chunk by length.
    const paras = buildParagraphsFromLines(lines);
    chapters = fallbackChapters(paras);
  }

  const offsets = [];
  let totalChars = 0;
  for (let i = 0; i < chapters.length; i += 1) {
    const ch = chapters[i];
    offsets.push(totalChars);
    const plain = ch.paragraphs.join('\n');
    ch.index = i;
    ch.plain = plain;
    ch.charCount = countChars(plain);
    ch.lower = null;
    totalChars += ch.charCount;
  }

  return {
    title: info.title,
    author: info.author,
    chapters,
    offsets,
    totalChars,
    hasHeadingChapters,
  };
}

/** Ensures per-chapter lowercase cache exists (used by Latin search). */
export function getLowerCache(chapter) {
  if (!chapter.lower) {
    const source = Array.isArray(chapter.blocks)
      ? chapter.blocks.map((b) => (b && typeof b.text === 'string' ? b.text : ''))
      : (chapter.paragraphs || []);
    chapter.lower = source.map((p) => String(p).toLowerCase());
  }
  return chapter.lower;
}

/** Convert a global book fraction (0..1) into chapter + within-chapter position. */
export function locateFraction(novel, fraction) {
  const chapters = novel?.chapters || [];
  if (!chapters.length) return { chapterIndex: 0, within: 0 };
  const f = clamp(Number(fraction) || 0, 0, 1);
  if (f >= 0.999999) return { chapterIndex: chapters.length - 1, within: 0.9999 };
  const total = Math.max(1, novel.totalChars);
  const target = f * total;
  let lo = 0;
  let hi = chapters.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    // The tiny epsilon keeps a position that sits exactly on a chapter
    // boundary from falling into the previous chapter due to float rounding
    // (e.g. (546 / 1247) * 1247 === 545.9999999999999).
    if ((novel.offsets[mid] || 0) <= target + 1e-6) lo = mid;
    else hi = mid - 1;
  }
  const chars = Math.max(1, chapters[lo].charCount);
  const within = clamp((target - (novel.offsets[lo] || 0)) / chars, 0, 0.9999);
  return { chapterIndex: lo, within };
}

/** Global fraction represented by a chapter position + fraction actually read in that chapter. */
export function fractionAt(novel, chapterIndex, readWithin = 0) {
  const chapters = novel?.chapters || [];
  if (!chapters.length) return 0;
  const total = Math.max(1, novel.totalChars);
  const idx = clamp(chapterIndex, 0, chapters.length - 1);
  const ch = chapters[idx];
  const before = novel.offsets[idx] || 0;
  return clamp((before + clamp(readWithin, 0, 1) * (ch?.charCount || 0)) / total, 0, 1);
}
