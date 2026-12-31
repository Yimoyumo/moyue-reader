'use strict';

const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  Menu,
  screen,
  protocol,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { parseEpub, EPUB_PARSER_VERSION, MAX_FILE_SIZE: MAX_EPUB_SIZE } = require('./books/epub.cjs');

// ---------------------------------------------------------------------------
// Paths & data directory
// ---------------------------------------------------------------------------
const DATA_DIR = process.env.MOYUE_DATA_DIR
  ? path.resolve(process.env.MOYUE_DATA_DIR)
  : path.join(app.getPath('appData'), 'moyue-reader');

fs.mkdirSync(DATA_DIR, { recursive: true });
app.setPath('userData', DATA_DIR);

const LIB_DIR = path.join(DATA_DIR, 'library');
const BOOKS_DIR = path.join(LIB_DIR, 'books');
const CACHE_DIR = path.join(LIB_DIR, 'cache');
const LIB_FILE = path.join(LIB_DIR, 'library.json');
const WIN_STATE_FILE = path.join(DATA_DIR, 'window-state.json');
const MAX_BOOK_SIZE = 250 * 1024 * 1024;
const ASSET_SCHEME = 'moyue-asset';
const COVER_EXTS = ['jpg', 'png', 'webp', 'gif', 'bmp'];
const ASSET_RE = /^[a-f0-9]{40}\.(jpg|png|webp|gif|bmp)$/;
const BOOK_ID_RE = /^b_[a-z0-9_]+$/;

protocol.registerSchemesAsPrivileged([{
  scheme: ASSET_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
}]);

let mainWindow = null;
let libraryCache = null;
let writeChain = Promise.resolve();
let pendingOpenFiles = [];

const isMac = process.platform === 'darwin';
const isDev = !app.isPackaged;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
async function ensureDirs() {
  await fsp.mkdir(BOOKS_DIR, { recursive: true });
  await fsp.mkdir(CACHE_DIR, { recursive: true });
}

function bookFormatFromPath(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (ext === '.epub') return 'epub';
  if (ext === '.txt') return 'txt';
  return null;
}

function cacheDirFor(id) {
  return path.join(CACHE_DIR, path.basename(String(id || '')));
}

function findCoverFile(id) {
  if (!BOOK_ID_RE.test(String(id || ''))) return null;
  const dir = cacheDirFor(id);
  for (const ext of COVER_EXTS) {
    const file = path.join(dir, `cover.${ext}`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function mimeForFile(fileName) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.bmp') return 'image/bmp';
  return 'application/octet-stream';
}

function enqueueWrite(fn) {
  writeChain = writeChain.then(fn, fn);
  return writeChain;
}

function sanitizeText(value, max = 400) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
}

function publicRecord(record) {
  const { ...rest } = record;
  return rest;
}

// ---------------------------------------------------------------------------
// Library persistence
// ---------------------------------------------------------------------------
function countHeadings(text) {
  const re = /^(?:第[零〇一二三四五六七八九十百千万两\d０-９]{1,12}[章节回卷部篇集话幕]|卷[零〇一二三四五六七八九十\d]{1,6}|序章|序言|序幕|楔子|引子|引言|前言|后记|尾声|终章|番外(?:篇)?)(?:[\s\u3000:：、.．·\-—–].{0,30})?$/;
  let count = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.length > 46) continue;
    if (/[。；]/.test(line)) continue;
    if (re.test(line)) count += 1;
  }
  return count;
}

async function seedLibrary() {
  const now = Date.now();
  const seedPath = path.join(app.getAppPath(), 'samples', 'sample-yunbian.txt');
  let records = [];
  try {
    // Read/write the bytes explicitly: fs.copyFile from inside app.asar can be
    // unreliable across Electron versions, while readFile/writeFile are patched.
    const seedBytes = await fsp.readFile(seedPath);
    const text = seedBytes.toString('utf8');
    const fileName = '云边书店.txt';
    const storedFile = 'sample-yunbian.txt';
    await fsp.writeFile(path.join(BOOKS_DIR, storedFile), seedBytes);
    records = [
      {
        id: 'sample-yunbian',
        title: '云边书店',
        author: '林晚',
        fileName,
        storedFile,
        size: Buffer.byteLength(text, 'utf8'),
        format: 'txt',
        hasCover: false,
        charCount: text.replace(/\s+/g, '').length,
        chapterCount: Math.max(1, countHeadings(text)),
        addedAt: now,
        lastReadAt: null,
        progress: null,
        bookmarks: [],
        pinned: false,
        encoding: 'utf-8',
        encodingAuto: true,
        isSample: true,
      },
    ];
  } catch (err) {
    console.error('[seed] unable to load sample book:', err);
  }
  const lib = { version: 1, books: records };
  await fsp.writeFile(LIB_FILE, JSON.stringify(lib, null, 2), 'utf8');
  return lib;
}

async function loadLibrary() {
  if (libraryCache) return libraryCache;
  await ensureDirs();
  try {
    const raw = await fsp.readFile(LIB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.books)) throw new Error('Invalid library format');
    libraryCache = { version: 1, books: parsed.books.filter((b) => b && typeof b.id === 'string') };
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      // Keep a backup of an unreadable library rather than silently losing it.
      try {
        await fsp.rename(LIB_FILE, `${LIB_FILE}.corrupt-${Date.now()}`);
      } catch (_) { /* ignore */ }
      libraryCache = await seedLibrary();
    } else {
      libraryCache = await seedLibrary();
    }
  }
  // Repair missing fields on old records.
  for (const b of libraryCache.books) {
    if (!Array.isArray(b.bookmarks)) b.bookmarks = [];
    if (typeof b.pinned !== 'boolean') b.pinned = false;
    if (typeof b.encoding !== 'string') b.encoding = 'utf-8';
    if (typeof b.encodingAuto !== 'boolean') b.encodingAuto = true;
    if (b.format !== 'epub' && b.format !== 'txt') {
      b.format = /\.epub$/i.test(String(b.storedFile || '')) ? 'epub' : 'txt';
    }
    if (b.format === 'epub') {
      if (typeof b.hasCover !== 'boolean') b.hasCover = Boolean(findCoverFile(b.id));
    } else if (b.hasCover === undefined) {
      b.hasCover = false;
    }
  }
  return libraryCache;
}

function saveLibrary() {
  return enqueueWrite(async () => {
    if (!libraryCache) return;
    const tmp = `${LIB_FILE}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(libraryCache, null, 2), 'utf8');
    await fsp.rename(tmp, LIB_FILE);
  });
}

// ---------------------------------------------------------------------------
// EPUB cache & import
// ---------------------------------------------------------------------------
async function writeEpubCache(bookId, parsed) {
  const dir = cacheDirFor(bookId);
  const assetsDir = path.join(dir, 'assets');
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(assetsDir, { recursive: true });
  for (const [name, data] of parsed.assets) {
    if (!ASSET_RE.test(name)) continue;
    await fsp.writeFile(path.join(assetsDir, name), data);
  }
  if (parsed.cover && parsed.cover.data && COVER_EXTS.includes(parsed.cover.ext)) {
    await fsp.writeFile(path.join(dir, `cover.${parsed.cover.ext}`), parsed.cover.data);
  }
  await fsp.writeFile(path.join(dir, 'book.json'), JSON.stringify(parsed.document), 'utf8');
}

async function getEpubDocument(record) {
  const cacheFile = path.join(cacheDirFor(record.id), 'book.json');
  try {
    const cached = JSON.parse(await fsp.readFile(cacheFile, 'utf8'));
    if (cached && cached.parserVersion === EPUB_PARSER_VERSION
      && Array.isArray(cached.chapters) && cached.chapters.length) {
      return cached;
    }
  } catch (_) { /* cache missing or stale */ }
  const full = path.join(BOOKS_DIR, path.basename(record.storedFile));
  if (!fs.existsSync(full)) throw new Error('找不到存储的图书文件');
  const parsed = await parseEpub(full);
  await writeEpubCache(record.id, parsed);
  record.hasCover = Boolean(parsed.document.cover);
  record.chapterCount = parsed.document.chapters.length;
  record.charCount = parsed.document.totalChars;
  await saveLibrary().catch(() => {});
  return parsed.document;
}

async function importEpubBook(lib, data, sourcePath, stat) {
  const id = `b_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const storedFile = `${id}.epub`;
  const dest = path.join(BOOKS_DIR, storedFile);
  await fsp.copyFile(sourcePath, dest);
  let parsed;
  try {
    parsed = await parseEpub(dest);
    await writeEpubCache(id, parsed);
  } catch (err) {
    try { await fsp.unlink(dest); } catch (_) { /* ignore */ }
    try { await fsp.rm(cacheDirFor(id), { recursive: true, force: true }); } catch (_) { /* ignore */ }
    throw err;
  }
  const doc = parsed.document;
  const fallbackName = path.basename(sourcePath);
  const record = {
    id,
    title: sanitizeText(doc.title, 120) || path.basename(sourcePath, path.extname(sourcePath)),
    author: sanitizeText(doc.author, 80) || '佚名',
    fileName: sanitizeText(data.fileName, 200) || fallbackName,
    storedFile,
    format: 'epub',
    hasCover: Boolean(doc.cover),
    size: stat.size,
    charCount: Math.max(0, Number(doc.totalChars) || 0),
    chapterCount: Math.max(1, doc.chapters.length),
    addedAt: Date.now(),
    lastReadAt: null,
    progress: null,
    bookmarks: [],
    pinned: false,
    encoding: 'utf-8',
    encodingAuto: true,
  };
  lib.books.unshift(record);
  await saveLibrary();
  return publicRecord(record);
}

// ---------------------------------------------------------------------------
// File reading
// ---------------------------------------------------------------------------
async function readFilePayloads(paths) {
  const list = Array.isArray(paths) ? paths.slice(0, 40) : [];
  const out = [];
  for (const p of list) {
    try {
      if (typeof p !== 'string' || !p) continue;
      const full = path.resolve(p);
      const format = bookFormatFromPath(full);
      if (!format) continue;
      const stat = await fsp.stat(full);
      if (!stat.isFile()) continue;
      if (stat.size > MAX_BOOK_SIZE) continue;
      const base = {
        path: full,
        name: path.basename(full),
        size: stat.size,
        format,
      };
      if (format === 'epub') {
        // EPUB bytes stay in the main process; the renderer only receives parsed text.
        out.push(base);
      } else {
        out.push({ ...base, data: await fsp.readFile(full) });
      }
    } catch (err) {
      console.warn('[read] skipped', p, err && err.message);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function registerIpc() {
  ipcMain.handle('dialog:open-books', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
    const result = await dialog.showOpenDialog(win, {
      title: '选择 TXT / EPUB 小说',
      buttonLabel: '导入到书架',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'TXT / EPUB 小说', extensions: ['txt', 'epub'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return [];
    return readFilePayloads(result.filePaths);
  });

  ipcMain.handle('files:read', async (_event, paths) => readFilePayloads(paths));

  ipcMain.handle('library:load', async () => {
    const lib = await loadLibrary();
    return { books: lib.books.map(publicRecord) };
  });

  ipcMain.handle('library:add', async (_event, payload) => {
    const lib = await loadLibrary();
    const data = payload || {};
    const sourcePath = typeof data.sourcePath === 'string' ? data.sourcePath : '';
    if (!sourcePath) throw new Error('缺少源文件路径');
    const stat = await fsp.stat(sourcePath);
    if (!stat.isFile()) throw new Error('源文件不存在');
    if (stat.size > MAX_BOOK_SIZE) throw new Error('文件过大（超过 250 MB）');

    const format = data.format === 'epub' || bookFormatFromPath(sourcePath) === 'epub' ? 'epub' : 'txt';
    if (format === 'epub') {
      if (stat.size > MAX_EPUB_SIZE) throw new Error('文件过大（超过 250 MB）');
      return importEpubBook(lib, data, sourcePath, stat);
    }

    const id = `b_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const storedFile = `${id}.txt`;
    const dest = path.join(BOOKS_DIR, storedFile);
    await fsp.copyFile(sourcePath, dest);

    const now = Date.now();
    const title = sanitizeText(data.title, 120) || path.basename(sourcePath, path.extname(sourcePath));
    const author = sanitizeText(data.author, 80) || '佚名';
    const fileName = sanitizeText(data.fileName, 200) || path.basename(sourcePath);
    const encoding = sanitizeText(data.encoding, 24) || 'utf-8';
    const record = {
      id,
      title,
      author,
      fileName,
      storedFile,
      format: 'txt',
      hasCover: false,
      size: stat.size,
      charCount: Math.max(0, Number(data.charCount) || 0),
      chapterCount: Math.max(1, Number(data.chapterCount) || 1),
      addedAt: now,
      lastReadAt: null,
      progress: null,
      bookmarks: [],
      pinned: false,
      encoding,
      encodingAuto: data.encodingAuto !== false,
    };
    lib.books.unshift(record);
    await saveLibrary();
    return publicRecord(record);
  });

  ipcMain.handle('library:update', async (_event, payload) => {
    const lib = await loadLibrary();
    const { id, patch } = payload || {};
    const record = lib.books.find((b) => b.id === id);
    if (!record) throw new Error('找不到这本书');
    const p = patch || {};
    const allowed = [
      'title', 'author', 'charCount', 'chapterCount', 'encoding', 'encodingAuto',
      'progress', 'bookmarks', 'lastReadAt', 'pinned',
    ];
    for (const key of allowed) {
      if (!(key in p)) continue;
      if (key === 'progress') {
        record.progress = p.progress && typeof p.progress === 'object' ? p.progress : null;
      } else if (key === 'bookmarks') {
        record.bookmarks = Array.isArray(p.bookmarks) ? p.bookmarks.slice(0, 500) : [];
      } else if (key === 'encodingAuto' || key === 'pinned') {
        record[key] = Boolean(p[key]);
      } else if (key === 'lastReadAt') {
        record.lastReadAt = Number(p.lastReadAt) || null;
      } else if (key === 'charCount' || key === 'chapterCount') {
        record[key] = Math.max(0, Number(p[key]) || 0);
      } else {
        record[key] = sanitizeText(p[key], 200);
      }
    }
    if ('progress' in p && !('lastReadAt' in p)) {
      record.lastReadAt = Date.now();
    }
    await saveLibrary();
    return publicRecord(record);
  });

  ipcMain.handle('library:remove', async (_event, id) => {
    const lib = await loadLibrary();
    const idx = lib.books.findIndex((b) => b.id === id);
    if (idx === -1) return false;
    const [removed] = lib.books.splice(idx, 1);
    await saveLibrary();
    if (removed.storedFile) {
      const full = path.join(BOOKS_DIR, path.basename(removed.storedFile));
      try { await fsp.unlink(full); } catch (_) { /* ignore */ }
    }
    try { await fsp.rm(cacheDirFor(removed.id), { recursive: true, force: true }); } catch (_) { /* ignore */ }
    return true;
  });

  ipcMain.handle('library:read', async (_event, id) => {
    const lib = await loadLibrary();
    const record = lib.books.find((b) => b.id === id);
    if (!record) throw new Error('找不到这本书');
    if (record.format === 'epub') {
      const document = await getEpubDocument(record);
      return { id: record.id, format: 'epub', document };
    }
    const full = path.join(BOOKS_DIR, path.basename(record.storedFile));
    const data = await fsp.readFile(full);
    return { id: record.id, format: 'txt', data, size: data.length };
  });

  ipcMain.handle('library:reveal', async (_event, id) => {
    const lib = await loadLibrary();
    const record = lib.books.find((b) => b.id === id);
    if (!record) return false;
    const full = path.join(BOOKS_DIR, path.basename(record.storedFile));
    if (!fs.existsSync(full)) return false;
    shell.showItemInFolder(full);
    return true;
  });

  ipcMain.handle('app:info', async () => ({
    version: app.getVersion(),
    platform: process.platform,
    dataDir: DATA_DIR,
    isDev,
  }));

  // Window controls (custom frame on Windows / Linux)
  const winFrom = (event) => BrowserWindow.fromWebContents(event.sender) || mainWindow;
  ipcMain.handle('window:minimize', (event) => { winFrom(event)?.minimize(); });
  ipcMain.handle('window:toggle-maximize', (event) => {
    const win = winFrom(event);
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('window:close', (event) => { winFrom(event)?.close(); });
  ipcMain.handle('window:is-maximized', (event) => Boolean(winFrom(event)?.isMaximized()));
}

// ---------------------------------------------------------------------------
// Local asset protocol: moyue-asset://cover/<bookId>
//                       moyue-asset://asset/<bookId>/<sha1>.<ext>
// ---------------------------------------------------------------------------
function registerAssetProtocol() {
  const notFound = () => new Response('Not found', { status: 404 });
  protocol.handle(ASSET_SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname === 'cover') {
        const id = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
        if (!BOOK_ID_RE.test(id)) return notFound();
        const file = findCoverFile(id);
        if (!file) return notFound();
        const data = await fsp.readFile(file);
        return new Response(new Uint8Array(data), {
          headers: { 'Content-Type': mimeForFile(file), 'Cache-Control': 'no-store' },
        });
      }
      if (url.hostname === 'asset') {
        const parts = url.pathname.replace(/^\/+/, '').split('/').map((p) => decodeURIComponent(p));
        if (parts.length !== 2) return notFound();
        const [id, asset] = parts;
        if (!BOOK_ID_RE.test(id) || !ASSET_RE.test(asset)) return notFound();
        const file = path.join(cacheDirFor(id), 'assets', asset);
        if (!fs.existsSync(file)) return notFound();
        const data = await fsp.readFile(file);
        return new Response(new Uint8Array(data), {
          headers: { 'Content-Type': mimeForFile(file), 'Cache-Control': 'public, max-age=31536000, immutable' },
        });
      }
      return notFound();
    } catch (_) {
      return notFound();
    }
  });
}

// ---------------------------------------------------------------------------
// Window state
// ---------------------------------------------------------------------------
function readWindowState() {
  try {
    const raw = fs.readFileSync(WIN_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Number.isFinite(parsed.width) && Number.isFinite(parsed.height)) return parsed;
  } catch (_) { /* first run */ }
  return null;
}

function initialBounds() {
  const primary = screen.getPrimaryDisplay().workArea;
  const fallback = {
    width: Math.max(1000, Math.min(1320, primary.width - 64)),
    height: Math.max(660, Math.min(860, primary.height - 56)),
  };
  const saved = readWindowState();
  if (!saved) return { ...fallback, maximized: false };

  const width = Math.min(Math.max(1000, saved.width), Math.max(1000, primary.width));
  const height = Math.min(Math.max(660, saved.height), Math.max(660, primary.height));
  let x = Number.isFinite(saved.x) ? saved.x : undefined;
  let y = Number.isFinite(saved.y) ? saved.y : undefined;
  if (x !== undefined && y !== undefined) {
    const displays = screen.getAllDisplays();
    const visible = displays.some((d) => {
      const a = d.workArea;
      return x + width > a.x + 80 && x < a.x + a.width - 80 && y + 40 > a.y && y < a.y + a.height - 40;
    });
    if (!visible) { x = undefined; y = undefined; }
  }
  return { width, height, x, y, maximized: Boolean(saved.maximized) };
}

function persistWindowState(win) {
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(WIN_STATE_FILE, JSON.stringify({
      x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, maximized,
    }), 'utf8');
  } catch (err) {
    console.warn('[window-state] save failed', err && err.message);
  }
}

function createWindow() {
  const bounds = initialBounds();
  const win = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: 1000,
    minHeight: 660,
    show: false,
    frame: isMac,
    titleBarStyle: isMac ? 'hiddenInset' : undefined,
    trafficLightPosition: isMac ? { x: 16, y: 14 } : undefined,
    backgroundColor: '#f5f0e6',
    title: '墨阅',
    icon: path.join(__dirname, '..', 'renderer', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  mainWindow = win;

  win.once('ready-to-show', () => {
    win.show();
    if (bounds.maximized) win.maximize();
    if (pendingOpenFiles.length) {
      win.webContents.send('app:open-files', pendingOpenFiles.splice(0));
    }
  });

  win.on('maximize', () => win.webContents.send('window:maximized', true));
  win.on('unmaximize', () => win.webContents.send('window:maximized', false));

  let saveTimer = null;
  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => persistWindowState(win), 350);
  };
  win.on('resize', scheduleSave);
  win.on('move', scheduleSave);
  win.on('close', () => {
    clearTimeout(saveTimer);
    persistWindowState(win);
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault();
  });
  win.webContents.on('did-finish-load', () => {
    if (pendingOpenFiles.length) {
      win.webContents.send('app:open-files', pendingOpenFiles.splice(0));
    }
  });

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  return win;
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
function extractBookArgs(argv) {
  const out = [];
  for (const arg of argv || []) {
    if (typeof arg !== 'string' || arg.startsWith('-')) continue;
    if (!/\.(txt|epub)$/i.test(arg)) continue;
    const full = path.resolve(arg);
    try {
      if (fs.statSync(full).isFile()) out.push(full);
    } catch (_) { /* ignore */ }
  }
  return out;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const files = extractBookArgs(argv);
    if (files.length) pendingOpenFiles.push(...files);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (files.length) mainWindow.webContents.send('app:open-files', pendingOpenFiles.splice(0));
    }
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.moyue.reader');
    Menu.setApplicationMenu(null);
    await ensureDirs();
    await loadLibrary().catch((err) => console.error('[library] init failed', err));
    registerAssetProtocol();
    registerIpc();
    pendingOpenFiles.push(...extractBookArgs(process.argv.slice(isDev ? 2 : 1)));
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (!isMac) app.quit();
  });
}
