'use strict';

const yauzl = require('yauzl');

const MAX_ENTRIES = 5000;
const MAX_ENTRY_SIZE = 30 * 1024 * 1024;
const MAX_TOTAL_SIZE = 500 * 1024 * 1024;

/** Normalize a ZIP entry path and reject traversal / absolute paths. */
function normalizeZipName(raw) {
  if (typeof raw !== 'string' || !raw || raw.includes('\0')) return null;
  let name = raw.replace(/\\/g, '/');
  if (name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return null;
  const segments = [];
  for (const part of name.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') return null;
    segments.push(part);
  }
  if (!segments.length) return null;
  return segments.join('/');
}

/**
 * Open an EPUB/ZIP archive lazily: only metadata is read up front and entry
 * payloads are streamed on demand with strict size validation.
 */
function openZip(filePath) {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, {
      lazyEntries: true,
      autoClose: false,
      decodeStrings: true,
      validateEntrySizes: true,
      strictFileNames: false,
    }, (err, zip) => {
      if (err) {
        reject(new Error('EPUB 文件损坏或不是有效的 ZIP 压缩包'));
        return;
      }

      const entries = new Map();
      let count = 0;
      let total = 0;
      let settled = false;

      const fail = (error) => {
        if (settled) return;
        settled = true;
        try { zip.close(); } catch (_) { /* ignore */ }
        reject(error);
      };

      zip.on('error', (error) => {
        if (error && /(invalid|file name|path)/i.test(String(error.message || ''))) {
          fail(new Error('EPUB 包含不安全的文件路径'));
        } else {
          fail(new Error('EPUB 文件读取失败或压缩包已损坏'));
        }
      });

      zip.on('entry', (entry) => {
        if (settled) return;
        try {
          count += 1;
          if (count > MAX_ENTRIES) throw new Error('EPUB 文件条目过多，已停止解析');
          if (/\/$/.test(entry.fileName)) {
            zip.readEntry();
            return;
          }
          const name = normalizeZipName(entry.fileName);
          if (!name) throw new Error('EPUB 包含不安全的文件路径');
          if ((entry.generalPurposeBitFlag & 0x1) !== 0) {
            throw new Error('EPUB 包含加密条目，暂不支持打开');
          }
          if (entry.uncompressedSize > MAX_ENTRY_SIZE) {
            throw new Error(`EPUB 内单个文件过大：${name}`);
          }
          total += entry.uncompressedSize;
          if (total > MAX_TOTAL_SIZE) throw new Error('EPUB 解压后体积超过限制');
          if (!entries.has(name)) entries.set(name, entry);
          zip.readEntry();
        } catch (error) {
          fail(error);
        }
      });

      zip.on('end', () => {
        if (settled) return;
        settled = true;
        resolve({
          names: () => Array.from(entries.keys()),
          has: (name) => entries.has(name),
          read: (name) => readEntry(zip, entries.get(name)),
          close: () => { try { zip.close(); } catch (_) { /* ignore */ } },
        });
      });

      zip.readEntry();
    });
  });
}

function readEntry(zip, entry) {
  if (!entry) return Promise.resolve(null);
  if (entry.uncompressedSize === 0) return Promise.resolve(Buffer.alloc(0));
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err) {
        reject(new Error(`EPUB 解压失败：${entry.fileName}`));
        return;
      }
      const chunks = [];
      let size = 0;
      let done = false;
      const fail = (error) => {
        if (done) return;
        done = true;
        try { stream.destroy(); } catch (_) { /* ignore */ }
        reject(error);
      };
      stream.on('data', (chunk) => {
        if (done) return;
        size += chunk.length;
        if (size > MAX_ENTRY_SIZE) {
          fail(new Error(`EPUB 内单个文件过大：${entry.fileName}`));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('error', () => fail(new Error(`EPUB 解压失败：${entry.fileName}`)));
      stream.on('end', () => {
        if (done) return;
        done = true;
        resolve(Buffer.concat(chunks, size));
      });
      stream.on('close', () => {
        if (!done) fail(new Error(`EPUB 解压失败：${entry.fileName}`));
      });
    });
  });
}

module.exports = {
  openZip,
  normalizeZipName,
  MAX_ENTRIES,
  MAX_ENTRY_SIZE,
  MAX_TOTAL_SIZE,
};
