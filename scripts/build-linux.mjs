#!/usr/bin/env node
/**
 * 墨阅 · Linux x64 packaging script.
 *
 * Outputs (in ./dist):
 *   - moyue-reader/                          unpacked, ready-to-run directory
 *   - moyue-reader-<version>-linux-x64.tar.gz portable archive
 *   - moyue-reader_<version>_amd64.deb       Debian/Ubuntu package
 *
 * It reuses the Electron runtime already installed in node_modules/electron/dist,
 * so packaging works even when GitHub release downloads are slow.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import * as asar from '@electron/asar';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const APP_DIR = path.join(DIST, 'moyue-reader');
const ELECTRON_DIST = path.join(ROOT, 'node_modules', 'electron', 'dist');
const ICON_PNG = path.join(ROOT, 'src', 'renderer', 'assets', 'icon.png');
const ARCH = process.arch === 'arm64' ? 'arm64' : process.arch === 'ia32' ? 'i386' : 'amd64';
const DEB_ARCH = process.arch === 'arm64' ? 'arm64' : process.arch === 'ia32' ? 'i386' : 'amd64';
const TAR_ARCH = process.arch === 'arm64' ? 'arm64' : 'x64';

function log(msg) { console.log(`\x1b[36m▸\x1b[0m ${msg}`); }
function run(cmd, args, opts = {}) {
  execFileSync(cmd, args, { stdio: 'inherit', cwd: ROOT, ...opts });
}
function dirSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(full);
    else if (entry.isFile()) total += fs.statSync(full).size;
  }
  return total;
}
function formatMB(bytes) { return `${(bytes / 1024 / 1024).toFixed(1)} MB`; }

function desktopEntry(execLine, icon) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=墨阅',
    'Name[en]=MoYue Reader',
    'GenericName=TXT 小说阅读器',
    'GenericName[en]=TXT Novel Reader',
    'Comment=安静好用的桌面 TXT 小说阅读器',
    'Comment[en]=A quiet, local TXT novel reader for your desktop',
    `Exec=${execLine}`,
    `Icon=${icon}`,
    'Terminal=false',
    'Categories=Office;Viewer;',
    'Keywords=novel;txt;reader;小说;阅读;墨阅;',
    'MimeType=text/plain;',
    'StartupNotify=true',
    'StartupWMClass=moyue',
    '',
  ].join('\n');
}

const LAUNCHER = `#!/bin/sh
# 墨阅 · MoYue Reader launcher
# Uses Chromium's SUID sandbox when it is properly installed (e.g. via .deb);
# otherwise starts with --no-sandbox so the portable build works without root.
SELF="$0"
if command -v readlink >/dev/null 2>&1; then
  SELF="$(readlink -f "$0" 2>/dev/null || printf '%s' "$0")"
fi
HERE="$(CDPATH= cd -- "$(dirname -- "$SELF")" && pwd)"
SANDBOX_FLAG="--no-sandbox"
if [ -u "$HERE/chrome-sandbox" ] && [ "$(stat -c %u "$HERE/chrome-sandbox" 2>/dev/null)" = "0" ]; then
  SANDBOX_FLAG=""
fi
exec "$HERE/moyue" $SANDBOX_FLAG "$@"
`;

// Electron 45+ downloads its binary lazily on first use instead of via a
// postinstall script, so a fresh `npm ci` (e.g. in CI) has no runtime yet.
const electronInstallScript = path.join(ROOT, 'node_modules', 'electron', 'install.js');
if (!fs.existsSync(path.join(ELECTRON_DIST, 'electron')) && fs.existsSync(electronInstallScript)) {
  log('Electron 运行时尚未下载，正在通过 electron/install.js 获取…');
  run(process.execPath, [electronInstallScript]);
}
if (!fs.existsSync(path.join(ELECTRON_DIST, 'electron'))) {
  console.error('Electron runtime not found. Run "node node_modules/electron/install.js" first.');
  process.exit(1);
}
for (const required of ['README.md', 'LICENSE', 'samples/sample-yunbian.txt', 'src/main/main.cjs']) {
  if (!fs.existsSync(path.join(ROOT, required))) {
    console.error(`Missing required file: ${required}`);
    process.exit(1);
  }
}

// Only clean previous Linux outputs so a local Windows build in dist/ survives.
fs.mkdirSync(DIST, { recursive: true });
for (const name of fs.readdirSync(DIST)) {
  if (
    name === 'moyue-reader'
    || name === '.app-stage'
    || name === '.deb-root'
    || name === '.desktop-check.desktop'
    || /^moyue-reader-.*-linux-.*\.tar\.gz$/.test(name)
    || /^moyue-reader_.*\.deb$/.test(name)
  ) {
    fs.rmSync(path.join(DIST, name), { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// 1. Assemble runtime directory
// ---------------------------------------------------------------------------
log('复制 Electron 运行时…');
fs.cpSync(ELECTRON_DIST, APP_DIR, { recursive: true, verbatimSymlinks: true });
fs.renameSync(path.join(APP_DIR, 'electron'), path.join(APP_DIR, 'moyue'));
for (const leftover of ['resources/default_app.asar', 'resources/electron.asar']) {
  fs.rmSync(path.join(APP_DIR, leftover), { force: true });
}
fs.writeFileSync(path.join(APP_DIR, 'moyue-reader'), LAUNCHER, { mode: 0o755 });
fs.copyFileSync(README_PATH(), path.join(APP_DIR, 'README.md'));
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(APP_DIR, 'LICENSE'));
fs.copyFileSync(ICON_PNG, path.join(APP_DIR, 'icon.png'));
fs.copyFileSync(path.join(ROOT, 'src', 'renderer', 'assets', 'icon.svg'), path.join(APP_DIR, 'icon.svg'));

function README_PATH() { return path.join(ROOT, 'README.md'); }

// ---------------------------------------------------------------------------
// 2. Pack application sources into app.asar
// ---------------------------------------------------------------------------
log('打包应用源码为 resources/app.asar…');
const STAGE = path.join(DIST, '.app-stage');
fs.mkdirSync(path.join(STAGE, 'samples'), { recursive: true });
const prodPackage = {
  name: pkg.name,
  productName: pkg.productName,
  version: VERSION,
  description: pkg.description,
  main: pkg.main,
  type: pkg.type,
  author: pkg.author,
  license: pkg.license,
};
fs.writeFileSync(path.join(STAGE, 'package.json'), JSON.stringify(prodPackage, null, 2));
fs.cpSync(path.join(ROOT, 'src'), path.join(STAGE, 'src'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'samples', 'sample-yunbian.txt'), path.join(STAGE, 'samples', 'sample-yunbian.txt'));
fs.copyFileSync(path.join(ROOT, 'README.md'), path.join(STAGE, 'README.md'));
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(STAGE, 'LICENSE'));

// Production dependencies (yauzl, parse5, fast-xml-parser, image-size and
// their transitive deps) must ship inside app.asar for the EPUB parser.
// Collect them from package-lock so devDependencies never leak into the app.
const prodModules = [];
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
for (const [key, meta] of Object.entries(lock.packages || {})) {
  if (!key || !key.startsWith('node_modules/')) continue;
  if (meta.dev || meta.devOptional) continue;
  const source = path.join(ROOT, key);
  if (!fs.existsSync(source)) continue;
  const target = path.join(STAGE, key);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true, dereference: true });
  prodModules.push(key);
}
log(`打包生产依赖（${prodModules.length} 个包）…`);
await asar.createPackage(STAGE, path.join(APP_DIR, 'resources', 'app.asar'));
fs.rmSync(STAGE, { recursive: true, force: true });
const asarSize = fs.statSync(path.join(APP_DIR, 'resources', 'app.asar')).size;
console.log(`  app.asar: ${formatMB(asarSize)}`);

// ---------------------------------------------------------------------------
// 3. Portable tar.gz
// ---------------------------------------------------------------------------
log('生成免安装压缩包…');
const tarName = `moyue-reader-${VERSION}-linux-${TAR_ARCH}.tar.gz`;
const tarPath = path.join(DIST, tarName);
run('tar', ['-czf', tarPath, '-C', DIST, 'moyue-reader']);

// ---------------------------------------------------------------------------
// 4. Debian package
// ---------------------------------------------------------------------------
log('生成 .deb 安装包…');
const DEB_ROOT = path.join(DIST, '.deb-root');
const DEB_APP = path.join(DEB_ROOT, 'opt', 'moyue-reader');
fs.mkdirSync(path.dirname(DEB_APP), { recursive: true });
fs.cpSync(APP_DIR, DEB_APP, { recursive: true });

const debDesktop = desktopEntry('/opt/moyue-reader/moyue-reader %F', 'moyue-reader');
const desktopDir = path.join(DEB_ROOT, 'usr', 'share', 'applications');
fs.mkdirSync(desktopDir, { recursive: true });
fs.writeFileSync(path.join(desktopDir, 'moyue-reader.desktop'), debDesktop, { mode: 0o644 });
const desktopCheckFile = path.join(DIST, '.desktop-check.desktop');
fs.writeFileSync(desktopCheckFile, debDesktop);
run('desktop-file-validate', [desktopCheckFile]);
fs.rmSync(desktopCheckFile, { force: true });

const iconDir = path.join(DEB_ROOT, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps');
fs.mkdirSync(iconDir, { recursive: true });
fs.copyFileSync(ICON_PNG, path.join(iconDir, 'moyue-reader.png'));

fs.mkdirSync(path.join(DEB_ROOT, 'usr', 'bin'), { recursive: true });
fs.symlinkSync('/opt/moyue-reader/moyue-reader', path.join(DEB_ROOT, 'usr', 'bin', 'moyue-reader'));

const DEBIAN = path.join(DEB_ROOT, 'DEBIAN');
fs.mkdirSync(DEBIAN, { recursive: true });
const installedKB = Math.ceil(dirSize(DEB_ROOT) / 1024);
const depends = [
  'libgtk-3-0 | libgtk-3-0t64',
  'libnotify4',
  'libnss3',
  'libxss1',
  'libxtst6',
  'xdg-utils',
  'libatspi2.0-0 | libatspi2.0-0t64',
  'libuuid1',
  'libsecret-1-0',
  'libgbm1',
  'libasound2 | libasound2t64',
  'libdrm2',
  'libxkbcommon0',
  'libxcomposite1',
  'libxdamage1',
  'libxfixes3',
  'libxrandr2',
  'libcups2 | libcups2t64',
  'libpangocairo-1.0-0',
  'libpango-1.0-0',
  'libcairo2',
  'libatk1.0-0 | libatk1.0-0t64',
  'libatk-bridge2.0-0 | libatk-bridge2.0-0t64',
  'libx11-6',
  'libxcb1',
  'libxext6',
  'libxi6',
].join(', ');
const control = [
  'Package: moyue-reader',
  `Version: ${VERSION}`,
  'Section: utils',
  'Priority: optional',
  `Architecture: ${DEB_ARCH}`,
  'Maintainer: MoYue <moyue@localhost>',
  `Installed-Size: ${installedKB}`,
  `Depends: ${depends}`,
  'Recommends: fonts-noto-cjk | fonts-wqy-zenhei | fonts-wqy-microhei',
  'Description: 墨阅 · 桌面 TXT 小说阅读器',
  ' 安静好用的本地 TXT 小说阅读器：自动识别 UTF-8 / GBK / Big5 / UTF-16 编码，',
  ' 自动整理章节与目录，支持翻页/滚动两种阅读模式、滚轮翻页、书签、全文搜索、',
  ' 多主题与字体设置。书籍副本、阅读进度与书签全部保存在本地，不联网。',
  '',
].join('\n');
fs.writeFileSync(path.join(DEBIAN, 'control'), control, { mode: 0o644 });

const postinst = `#!/bin/sh
set -e
APP_DIR="/opt/moyue-reader"
if [ -f "$APP_DIR/chrome-sandbox" ]; then
  chown root:root "$APP_DIR/chrome-sandbox" || true
  chmod 4755 "$APP_DIR/chrome-sandbox" || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
exit 0
`;
const postrm = `#!/bin/sh
set -e
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
exit 0
`;
fs.writeFileSync(path.join(DEBIAN, 'postinst'), postinst, { mode: 0o755 });
fs.writeFileSync(path.join(DEBIAN, 'postrm'), postrm, { mode: 0o755 });

const debName = `moyue-reader_${VERSION}_${ARCH}.deb`;
const debPath = path.join(DIST, debName);
run('dpkg-deb', ['--build', '--root-owner-group', DEB_ROOT, debPath]);
fs.rmSync(DEB_ROOT, { recursive: true, force: true });

// ---------------------------------------------------------------------------
// 5. Summary
// ---------------------------------------------------------------------------
const unpackedBytes = dirSize(APP_DIR);
console.log('\n打包完成：');
console.log(`  dist/${path.basename(tarPath)}  (${formatMB(fs.statSync(tarPath).size)})`);
console.log(`  dist/${debName}  (${formatMB(fs.statSync(debPath).size)})`);
console.log(`  dist/moyue-reader/  (${formatMB(unpackedBytes)}，解压后的运行目录)`);
console.log('\n运行方式：');
console.log('  ./dist/moyue-reader/moyue-reader');
console.log(`  sudo apt install ./dist/${debName}`);
