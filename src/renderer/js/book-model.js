import { countChars } from './util.js';

function normalizeBlock(block) {
  if (!block || typeof block !== 'object') return null;
  if (block.type === 'img') {
    if (!block.asset) return null;
    return {
      type: 'img',
      asset: String(block.asset),
      width: Math.max(0, Math.round(Number(block.width) || 0)),
      height: Math.max(0, Math.round(Number(block.height) || 0)),
      alt: String(block.alt || ''),
    };
  }
  if (block.type === 'hr') return { type: 'hr' };
  const text = String(block.text ?? '');
  if (!text.trim()) return null;
  if (block.type === 'h') {
    const level = Math.min(6, Math.max(1, Math.round(Number(block.level) || 2)));
    return { type: 'h', level, text };
  }
  if (block.type === 'quote') return { type: 'quote', text };
  return { type: 'p', text };
}

/**
 * Ensure any parsed book (TXT with paragraphs or EPUB from the main process)
 * uses the unified block model expected by the reader.
 */
export function ensureBlockNovel(novel) {
  if (!novel || !Array.isArray(novel.chapters)) return novel;
  const chapters = novel.chapters.map((ch, ci) => {
    const sourceBlocks = Array.isArray(ch.blocks) && ch.blocks.length
      ? ch.blocks
      : (Array.isArray(ch.paragraphs) ? ch.paragraphs.map((text) => ({ type: 'p', text })) : []);
    const blocks = sourceBlocks.map(normalizeBlock).filter(Boolean);
    const charCount = Number.isFinite(Number(ch.charCount))
      ? Number(ch.charCount)
      : blocks.reduce((sum, b) => sum + (b.text ? countChars(b.text) : 0), 0);
    return {
      ...ch,
      id: ch.id || `c${ci}`,
      blocks,
      charCount,
    };
  });

  const offsets = [];
  let totalChars = 0;
  for (const ch of chapters) {
    offsets.push(totalChars);
    totalChars += ch.charCount || 0;
  }
  const hasOffsets = Array.isArray(novel.offsets) && novel.offsets.length === chapters.length;
  return {
    ...novel,
    format: novel.format || 'txt',
    chapters,
    offsets: hasOffsets ? novel.offsets : offsets,
    totalChars: hasOffsets && Number.isFinite(Number(novel.totalChars)) ? Number(novel.totalChars) : totalChars,
  };
}
