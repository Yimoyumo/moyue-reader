#!/usr/bin/env node
/**
 * 墨阅 · Windows x64 packaging script (electron-builder).
 *
 * Outputs (in ./dist):
 *   - moyue-reader-setup-<version>.exe       NSIS installer (per-user by default, optional custom dir)
 *   - moyue-reader-<version>-win-x64.zip     portable archive
 *   - win-unpacked/moyue-reader.exe          unpacked, ready-to-run directory
 *
 * Usage:
 *   npm run build:win              full build (installer + zip)
 *   npm run build:win -- --dir     unpacked directory only (useful for smoke tests)
 *
 * Recommended on Windows or GitHub Actions `windows-latest`. When run on Linux/macOS,
 * electron-builder downloads its own Wine/NSIS toolset on first use.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as asar from '@electron/asar';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const ICON = path.join(ROOT, 'build', 'icon.ico');
const BUILDER_CLI = path.join(ROOT, 'node_modules', 'electron-builder', 'cli.js');
const passthroughArgs = process.argv.slice(2);
const dirOnly = passthroughArgs.includes('--dir');
const UNPACKED_DIR = path.join(DIST, 'win-unpacked');
const EXE_NAME = 'moyue-reader.exe';

function log(msg) { console.log(`\x1b[36m▸\x1b[0m ${msg}`); }
function fail(msg) {
  console.error(`\x1b[31m✗\x1b[0m ${msg}`);
  process.exit(1);
}
function formatMB(bytes) { return `${(bytes / 1024 / 1024).toFixed(1)} MB`; }

for (const required of [
  'package.json',
  'README.md',
  'LICENSE',
  'samples/sample-yunbian.txt',
  'src/main/main.cjs',
  'src/renderer/index.html',
]) {
  if (!fs.existsSync(path.join(ROOT, required))) fail(`缺少必要文件：${required}`);
}
if (!fs.existsSync(ICON)) fail('缺少 Windows 图标 build/icon.ico');
if (!fs.existsSync(BUILDER_CLI)) fail('未找到 electron-builder，请先运行 "npm install"');
if (pkg.build?.appId !== 'com.moyue.reader') {
  fail('package.json 的 build.appId 应与主进程 app.setAppUserModelId("com.moyue.reader") 保持一致');
}

// Building the NSIS installer on Linux/macOS needs a system `wine` binary to run
// the generated installer once (to produce the uninstaller). An unpacked `--dir`
// build doesn't need it. Windows and windows-latest CI need nothing extra.
if (!dirOnly && process.platform !== 'win32') {
  const probe = spawnSync('wine', ['--version'], { stdio: 'ignore' });
  if (probe.error) {
    fail(
      '生成 NSIS 安装包需要系统已安装 Wine（PATH 中要有 "wine" 命令，例如 sudo apt install wine64）。\n' +
      '  推荐在 Windows 本机或 GitHub Actions 的 windows-latest 上运行 npm run build:win；\n' +
      '  在 Linux / macOS 上只生成解压目录可运行：npm run build:win -- --dir（不需要 Wine）。',
    );
  }
}

log(`electron-builder ${JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'electron-builder', 'package.json'), 'utf8')).version} · 墨阅 ${VERSION} · Windows x64`);

// Only clean Windows outputs; keep Linux artifacts when both are built locally.
fs.mkdirSync(DIST, { recursive: true });
fs.rmSync(UNPACKED_DIR, { recursive: true, force: true });
if (!dirOnly) {
  for (const name of fs.readdirSync(DIST)) {
    if (/^moyue-reader-setup-.*\.exe$/i.test(name)
      || /^moyue-reader-.*-win-x64\.zip$/i.test(name)
      || /^moyue-reader-.*\.nsis\.7z$/i.test(name)) {
      fs.rmSync(path.join(DIST, name), { force: true });
    }
  }
}

const args = [BUILDER_CLI, '--win', '--x64', '--publish', 'never', ...passthroughArgs];
const result = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit' });
if (result.error) fail(`无法启动 electron-builder：${result.error.message}`);
if (result.status !== 0) process.exit(result.status ?? 1);

const exePath = path.join(UNPACKED_DIR, EXE_NAME);
const asarPath = path.join(UNPACKED_DIR, 'resources', 'app.asar');
if (!fs.existsSync(exePath)) fail(`打包完成但未找到 ${path.relative(ROOT, exePath)}`);
if (!fs.existsSync(asarPath)) fail(`打包完成但未找到 ${path.relative(ROOT, asarPath)}`);

// Guard against accidentally shipping tests, docs or build scripts inside app.asar.
// Normalize separators first: @electron/asar returns backslash-prefixed paths on Windows.
const asarEntries = asar.listPackage(asarPath).map((entry) => `/${entry.replace(/\\/g, '/').replace(/^\/+/, '')}`);
for (const expected of [
  '/package.json',
  '/src/main/main.cjs',
  '/src/renderer/index.html',
  '/samples/sample-yunbian.txt',
  '/node_modules/yauzl/package.json',
  '/node_modules/fast-xml-parser/package.json',
  '/node_modules/parse5/package.json',
  '/node_modules/image-size/package.json',
]) {
  if (!asarEntries.includes(expected)) fail(`app.asar 缺少 ${expected}`);
}
for (const forbidden of ['/tests', '/scripts', '/docs', '/build']) {
  if (asarEntries.some((entry) => entry === forbidden || entry.startsWith(`${forbidden}/`))) {
    fail(`app.asar 不应包含 ${forbidden}，请检查 package.json 的 build.files 白名单`);
  }
}

console.log('\n打包完成：');
console.log(`  dist/${path.basename(UNPACKED_DIR)}/${EXE_NAME}  (${formatMB(fs.statSync(exePath).size)}，解压目录)`);
if (!dirOnly) {
  const nsisName = `moyue-reader-setup-${VERSION}.exe`;
  const zipName = `moyue-reader-${VERSION}-win-x64.zip`;
  const nsisPath = path.join(DIST, nsisName);
  const zipPath = path.join(DIST, zipName);
  if (!fs.existsSync(nsisPath)) fail(`未生成安装包 dist/${nsisName}`);
  if (!fs.existsSync(zipPath)) fail(`未生成便携包 dist/${zipName}`);
  console.log(`  dist/${nsisName}  (${formatMB(fs.statSync(nsisPath).size)})`);
  console.log(`  dist/${zipName}  (${formatMB(fs.statSync(zipPath).size)})`);
  console.log('\n使用方式：');
  console.log(`  安装版：双击 dist/${nsisName}`);
  console.log(`  便携版：解压 dist/${zipName} 后运行 ${EXE_NAME}`);
} else {
  console.log('\n仅生成解压目录，可直接运行冒烟测试：');
  console.log('  node tests/packaged-smoke.mjs');
}
