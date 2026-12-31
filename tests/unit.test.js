import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  buildParagraphsFromLines, extractBookInfo, fractionAt, getLowerCache, locateFraction,
  matchHeadingLine, parseNovel,
} from '../src/renderer/js/parser.js';
import { ensureBlockNovel } from '../src/renderer/js/book-model.js';
import { decodeBook, detectEncoding, encodingLabel, normalizeEncoding, toUint8Array } from '../src/renderer/js/encoding.js';
import { countChars, formatCount } from '../src/renderer/js/util.js';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/renderer/js/config.js';

const require = createRequire(import.meta.url);
const { parseEpub, EPUB_PARSER_VERSION } = require('../src/main/books/epub.cjs');
const { xhtmlToBlocks, cleanText } = require('../src/main/books/html.cjs');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const EPUB_FIXTURES = path.join(__dirname, 'fixtures', 'epub');

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  \x1b[31m✗ ${name}\x1b[0m\n    ${err.stack || err.message}`);
  }
}
function b64(s) { return new Uint8Array(Buffer.from(s, 'base64')); }

const GBK_B64 = 'obbT6s/vvsnKwqG3Ctf31d+jurnLxM8KCrXa0rvVwiDG8LfnwcsKCqGhoaHT6rTTz++/2sLkz8LAtKOsx+DKr7DlsbvPtLXDt6LBwaGjCgq12rb+1cIguenIywoKoaGhocv9s8XXxdK7sNG+ycmho6zC/cL919+5/cqvx8Whow==';
const BIG5_B64 = 'oW2u/MPkqrq/T7bwoW4Kp0CqzKFHs6+rQwoKssSkQLO5IMP6sF+quq7JrdQKCqFAoUCyTbHhqrqu/K2xwtC126RAvGjBocP6oUG/T7bwpmLD+rjMrVnB9K1ZsnuhQwoKssSkR7O5IMJrr+gKCqFAoUC6rrLuvmGppKq6rsmt1KFBv0+28Kq6pfqktMLCq0e126FD';

console.log('\nParser');

await test('sample book is parsed into 6 clean chapters', () => {
  const text = fs.readFileSync(path.join(root, 'samples/sample-yunbian.txt'), 'utf8');
  const novel = parseNovel(text, '云边书店.txt');
  assert.equal(novel.title, '云边书店');
  assert.equal(novel.author, '林晚');
  assert.equal(novel.chapters.length, 6);
  assert.equal(novel.chapters[0].title, '第一章 雨天的旧书');
  assert.equal(novel.chapters[0].paragraphs[0], '栖云镇的雨，总是从海那边来的。');
  assert.equal(novel.chapters.at(-1).title, '后记 写给推门进来的人');
  assert.ok(novel.totalChars > 5000);
  assert.equal(novel.hasHeadingChapters, true);
});

await test('Windows CRLF text with UTF-16LE BOM (Notepad style) decodes and parses cleanly', () => {
  const raw = [
    '《记事本小说》',
    '作者：测试',
    '',
    '第一章 开始',
    '　　这是第一段。',
    '　　这是第二段。',
    '',
    '第二章 继续',
    '　　这是第三段。',
    '',
  ].join('\r\n');
  const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(raw, 'utf16le')]);
  const decoded = decodeBook(new Uint8Array(bytes));
  assert.equal(decoded.encoding, 'utf-16le');
  assert.equal(decoded.text.includes('\r'), false);
  const novel = parseNovel(decoded.text, '记事本小说 卷三第.txt');
  assert.equal(novel.title, '记事本小说');
  assert.equal(novel.author, '测试');
  assert.deepEqual(novel.chapters.map((c) => c.title), ['第一章 开始', '第二章 继续']);
  assert.deepEqual(novel.chapters[0].paragraphs, ['这是第一段。', '这是第二段。']);
  assert.deepEqual(novel.chapters[1].paragraphs, ['这是第三段。']);
});

await test('chapter headings with commas, stops and exclamation marks are recognised', () => {
  assert.equal(matchHeadingLine('第五章 有枕头了，就该睡觉了'), '第五章 有枕头了，就该睡觉了');
  assert.equal(matchHeadingLine('第十六章 听我说话啊！'), '第十六章 听我说话啊！');
  assert.equal(matchHeadingLine('第三百四十五章 再等等我。'), '第三百四十五章 再等等我。');
  assert.equal(matchHeadingLine('第１２章 结束'), '第１２章 结束');
  assert.equal(matchHeadingLine('第一卷 风起'), '第一卷 风起');
  assert.equal(matchHeadingLine('Chapter 12 The Sea'), 'Chapter 12 The Sea');
  assert.equal(matchHeadingLine('第一条 总则'), null);
});

await test('sentence-like lines are not mistaken for headings', () => {
  assert.equal(matchHeadingLine('第一章的内容很长'), null);
  assert.equal(matchHeadingLine('第一节下课，被老师叫醒之后大家反而更精神了。'), null);
  assert.equal(matchHeadingLine('他说第一章 很好看。'), null);
  assert.equal(matchHeadingLine('第一章：'), null);
});

await test('book metadata extraction handles common filename patterns', () => {
  const a = extractBookInfo('《诡秘之主》作者：爱潜水的乌贼.txt');
  assert.deepEqual(a, { title: '诡秘之主', author: '爱潜水的乌贼' });

  const b = extractBookInfo('长夜未央，灯火可亲！卷三第.txt', '免责声明\n长夜未央，灯火可亲！\n作者：林知秋\n简介：\n正文');
  assert.equal(b.title, '长夜未央，灯火可亲！');
  assert.equal(b.author, '林知秋');

  const c = extractBookInfo('download-123.txt', '《海边灯塔》\n林晚 著\n\n第一章 起风');
  assert.equal(c.title, '海边灯塔');
  assert.equal(c.author, '林晚');

  const d = extractBookInfo('我的小说 作者：张三（全本）.txt');
  assert.equal(d.title, '我的小说');
  assert.equal(d.author, '张三');
});

await test('synopsis/promo preamble becomes a clean 简介 chapter', () => {
  const text = [
    '————————————————————',
    '更多免费资源《关注公众号：某某小说》获取',
    '仅供学习交流 24小时内必须删掉文件。',
    '————————————————————',
    '测试书名',
    '作者：测试作者',
    '简介：',
    '“你是说，这是个反派的故事？”',
    '她看着眼前的人，沉默了很久。',
    '',
    '第一章 开始',
    '　　这是正文第一段。',
    '第二章 继续',
    '　　这是正文第二段。',
  ].join('\n');
  const novel = parseNovel(text, '测试书名 卷三第.txt');
  assert.equal(novel.title, '测试书名');
  assert.equal(novel.author, '测试作者');
  assert.deepEqual(novel.chapters.map((c) => c.title), ['简介', '第一章 开始', '第二章 继续']);
  assert.equal(novel.chapters[0].paragraphs.length, 2);
  assert.ok(!novel.chapters[0].paragraphs.join('').includes('公众号'));
});

await test('table-of-contents headings without body are dropped', () => {
  const text = '目录\n第一章 开始\n第二章 继续\n\n第一章 开始\n　　正文一。\n第二章 继续\n　　正文二。\n';
  const novel = parseNovel(text, '目录测试.txt');
  assert.deepEqual(novel.chapters.map((c) => c.title), ['第一章 开始', '第二章 继续']);
});

await test('a standalone volume heading does not swallow chapter one', () => {
  const text = '第一卷\n第一章 初遇\n　　正文一。\n第二章 再见\n　　正文二。\n';
  const novel = parseNovel(text, 'x.txt');
  assert.deepEqual(novel.chapters.map((c) => c.title), ['第一章 初遇', '第二章 再见']);
});

await test('books without headings are split into readable chunks', () => {
  const para = '这是一个没有章节标题的长篇故事段落，用来测试自动分节是否可靠。';
  const paragraphs = Array.from({ length: 260 }, (_, i) => `第${i + 1}段。${para}`).join('\n\n');
  const novel = parseNovel(paragraphs, '无标题长文.txt');
  assert.ok(novel.chapters.length >= 2, `expected multiple chunks, got ${novel.chapters.length}`);
  assert.equal(novel.chapters[0].title, '第 1 节');
  assert.equal(novel.hasHeadingChapters, false);
  assert.ok(novel.chapters.every((c) => c.paragraphs.length > 0));
});

await test('very short heading-less text becomes a single 正文 chapter', () => {
  const novel = parseNovel('　　短篇故事，只有一段。\n', '短篇.txt');
  assert.equal(novel.chapters.length, 1);
  assert.equal(novel.chapters[0].title, '正文');
  assert.equal(novel.chapters[0].paragraphs[0], '短篇故事，只有一段。');
});

await test('indented layout merges hard-wrapped continuation lines', () => {
  const paras = buildParagraphsFromLines([
    '　　第一段第一行，',
    '没有缩进的续行。',
    '　　第二段从这里开始。',
    '继续第二段。',
  ]);
  assert.deepEqual(paras, ['第一段第一行，没有缩进的续行。', '第二段从这里开始。继续第二段。']);
});

await test('blank-line separated layout keeps one paragraph per line', () => {
  const paras = buildParagraphsFromLines(['第一段。', '', '第二段。', '', '第三段。']);
  assert.deepEqual(paras, ['第一段。', '第二段。', '第三段。']);
});

await test('hard-wrapped text without indentation or blank lines is merged by sentence', () => {
  const paras = buildParagraphsFromLines([
    '春日的风从山谷里吹来带着一点潮湿的凉意和青草',
    '的香气，程远背着旧书包沿着铁轨一直往北走。',
    '他记得父亲离开的那天也是这样的天气，天空很',
    '蓝，蓝得让人心里发慌，远处传来火车的鸣笛。',
    '多年以后他仍然会想起那个站在月台上的少年，',
    '想起他攥在手里没有送出去的那一封信。',
  ]);
  assert.equal(paras.length, 3);
  assert.ok(paras[0].endsWith('往北走。'));
  assert.ok(paras[1].endsWith('鸣笛。'));
});

await test('locateFraction and fractionAt map positions consistently', () => {
  const text = fs.readFileSync(path.join(root, 'samples/sample-yunbian.txt'), 'utf8');
  const novel = parseNovel(text, '云边书店.txt');
  for (const f of [0, 0.1, 0.35, 0.5, 0.77, 0.999]) {
    const loc = locateFraction(novel, f);
    const ch = novel.chapters[loc.chapterIndex];
    const frac = fractionAt(novel, loc.chapterIndex, loc.within);
    assert.ok(Math.abs(frac - f) < 0.002, `${f} -> ${frac}`);
    assert.ok(ch.charCount > 0);
  }
  const end = locateFraction(novel, 1);
  assert.equal(end.chapterIndex, novel.chapters.length - 1);
  assert.equal(end.within, 0.9999);
  assert.equal(fractionAt(novel, novel.chapters.length - 1, 1), 1);

  // Exact chapter starts must survive a fraction round-trip (float-safe).
  for (let i = 0; i < novel.chapters.length; i += 1) {
    const f = fractionAt(novel, i, 0);
    const loc = locateFraction(novel, f);
    assert.equal(loc.chapterIndex, i, `chapter ${i} start should map back to chapter ${i}`);
    assert.ok(loc.within < 1e-6);
  }
});

await test('character counting and formatting', () => {
  assert.equal(countChars('你好， 世界！\n'), 6);
  assert.equal(formatCount(5615), '5,615 字');
  assert.equal(formatCount(1165683), '117 万字');
  assert.equal(formatCount(125000), '12.5 万字');
});

console.log('\nEncoding');

await test('UTF-8 with and without BOM decodes cleanly', () => {
  const raw = fs.readFileSync(path.join(root, 'samples/sample-yunbian.txt'));
  const withBom = new Uint8Array(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), raw]));
  assert.equal(detectEncoding(withBom), 'utf-8');
  assert.equal(decodeBook(withBom).encoding, 'utf-8');
  assert.ok(decodeBook(withBom).text.startsWith('《云边书店》'));
  assert.equal(decodeBook(raw, 'auto').text.includes('\r'), false);
});

await test('GBK file is detected and decoded as GB18030', () => {
  const bytes = b64(GBK_B64);
  assert.equal(detectEncoding(bytes), 'gb18030');
  const decoded = decodeBook(bytes);
  assert.equal(decoded.encoding, 'gb18030');
  assert.ok(decoded.text.includes('雨从巷口落下来'));
  const novel = parseNovel(decoded.text, '雨巷旧事.txt');
  assert.equal(novel.title, '雨巷旧事');
  assert.equal(novel.author, '顾南');
  assert.equal(novel.chapters.length, 2);
});

await test('Big5 file is detected and decoded as Big5', () => {
  const bytes = b64(BIG5_B64);
  assert.equal(detectEncoding(bytes), 'big5');
  const decoded = decodeBook(bytes);
  assert.equal(decoded.encoding, 'big5');
  assert.ok(decoded.text.includes('清晨的海面覆著一層薄霧'));
  const novel = parseNovel(decoded.text, '海邊的燈塔.txt');
  assert.equal(novel.title, '海邊的燈塔');
  assert.equal(novel.author, '陳青');
  assert.equal(novel.chapters.length, 2);
});

await test('UTF-16 LE / BE with BOM is detected', () => {
  const text = '第一章 起风了\n\n　　雨落下来了。\n第二章 归途\n\n　　灯还亮着。';
  const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  assert.equal(detectEncoding(new Uint8Array(le)), 'utf-16le');
  assert.equal(decodeBook(new Uint8Array(le)).text, text);

  const leBody = Buffer.from(text, 'utf16le');
  const beBody = Buffer.alloc(leBody.length);
  for (let i = 0; i < leBody.length; i += 2) { beBody[i] = leBody[i + 1]; beBody[i + 1] = leBody[i]; }
  const be = Buffer.concat([Buffer.from([0xfe, 0xff]), beBody]);
  assert.equal(detectEncoding(new Uint8Array(be)), 'utf-16be');
  assert.equal(decodeBook(new Uint8Array(be)).text, text);
});

await test('UTF-16 without BOM is detected from byte lanes', () => {
  const text = Array.from({ length: 12 }, (_, i) => `第一章 第${i + 1}节\n\n　　这是没有 BOM 的 UTF-16 测试文本，用来验证编码检测是否可靠。`).join('\n');
  const le = new Uint8Array(Buffer.from(text, 'utf16le'));
  assert.equal(detectEncoding(le), 'utf-16le');
  const be = new Uint8Array(le.length);
  for (let i = 0; i < le.length; i += 2) { be[i] = le[i + 1]; be[i + 1] = le[i]; }
  assert.equal(detectEncoding(be), 'utf-16be');
});

await test('manual encoding override and aliases', () => {
  const gbk = b64(GBK_B64);
  assert.equal(decodeBook(gbk, 'gbk').encoding, 'gb18030');
  assert.ok(decodeBook(gbk, 'utf-8').text.includes('\uFFFD'));
  assert.equal(normalizeEncoding('GB2312'), 'gb18030');
  assert.equal(normalizeEncoding('big-5'), 'big5');
  assert.equal(normalizeEncoding('auto'), 'auto');
  assert.equal(encodingLabel('gb18030'), 'GB18030 / GBK');
  assert.ok(toUint8Array(Buffer.from('abc')) instanceof Uint8Array);
  assert.equal(toUint8Array({ type: 'Buffer', data: [97, 98] }).length, 2);
});

console.log('\nSettings');

await test('settings are normalised and clamped', () => {
  const s = normalizeSettings({ theme: 'nope', font: 'sans', fontSize: 99, lineHeight: 0.1, pageWidth: 777, mode: 'weird', indent: false });
  assert.equal(s.theme, DEFAULT_SETTINGS.theme);
  assert.equal(s.font, 'sans');
  assert.equal(s.fontSize, 32);
  assert.equal(s.lineHeight, 1.4);
  assert.equal(s.pageWidth, DEFAULT_SETTINGS.pageWidth);
  assert.equal(s.mode, 'paged');
  assert.equal(s.indent, false);

  const d = normalizeSettings(null);
  assert.deepEqual(d, { ...DEFAULT_SETTINGS });
});

console.log('\nEPUB');

await test('EPUB3: nav anchors split a single XHTML into chapters; images, cover and sanitization work', async () => {
  const parsed = await parseEpub(path.join(EPUB_FIXTURES, 'sample-epub3.epub'));
  const doc = parsed.document;
  assert.equal(doc.format, 'epub');
  assert.equal(doc.parserVersion, EPUB_PARSER_VERSION);
  assert.equal(doc.title, '星海拾遗');
  assert.equal(doc.author, '测试作者');
  assert.match(doc.description, /测试/);
  assert.equal(doc.description.includes('<'), false);
  assert.deepEqual(doc.chapters.map((c) => c.title), ['第一章 启航', '第二章 风浪', '第三章 归港']);
  assert.equal(doc.chapters.length, 3);
  assert.ok(doc.chapters.every((c) => Array.isArray(c.blocks) && c.blocks.length > 0 && c.id.startsWith('c')));
  assert.equal(doc.offsets.length, 3);
  assert.equal(doc.offsets[0], 0);
  assert.equal(doc.totalChars, doc.chapters.reduce((n, c) => n + c.charCount, 0));

  const ch1 = doc.chapters[0];
  assert.equal(ch1.blocks[0].type, 'p');
  assert.match(ch1.blocks[0].text, /^海风从码头吹来，带着一点咸味/);
  const img = ch1.blocks.find((b) => b.type === 'img');
  assert.ok(img, 'inline image should be kept');
  assert.match(img.asset, /^[a-f0-9]{40}\.png$/);
  assert.equal(img.width, 160);
  assert.equal(img.height, 100);
  assert.ok(parsed.assets.has(img.asset));

  const ch2 = doc.chapters[1];
  assert.ok(ch2.blocks.some((b) => b.type === 'quote' && b.text.includes('别怕')));
  const ch2Text = ch2.blocks.map((b) => b.text || '').join('');
  assert.equal(ch2Text.includes('远程图片'), false);
  assert.equal(ch2Text.includes('alert'), false);
  const allText = doc.chapters.flatMap((c) => c.blocks.map((b) => b.text || '')).join('');
  assert.equal(allText.includes('alert'), false);
  assert.equal(allText.includes('xing'), false, 'ruby annotations should be dropped');
  const ch3 = doc.chapters[2];
  assert.ok(ch3.blocks.some((b) => b.type === 'p' && b.text.includes('星海之间')));
  assert.ok(ch3.blocks.some((b) => b.type === 'p' && b.text.includes('启航 三日')));
  assert.deepEqual(doc.cover, { file: 'cover.png', width: 120, height: 180 });
  assert.ok(parsed.cover && Buffer.isBuffer(parsed.cover.data));
  assert.ok(parsed.assets.size >= 2);
});

await test('EPUB2: NCX TOC, anchor split, JPEG cover and font-only obfuscation are supported', async () => {
  const parsed = await parseEpub(path.join(EPUB_FIXTURES, 'sample-epub2.epub'));
  const doc = parsed.document;
  assert.equal(doc.title, '旧卷余音');
  assert.equal(doc.author, '旧作者');
  assert.deepEqual(doc.chapters.map((c) => c.title), ['第一卷 旧事', '第一章 老屋', '第二章 新雨']);
  assert.match(doc.chapters[0].blocks[0].text, /卷首小引/);
  assert.match(doc.chapters[1].blocks[0].text, /老屋的院墙/);
  assert.equal(doc.chapters[1].blocks.some((b) => b.type === 'h'), false, 'duplicate chapter heading should be dropped');
  assert.deepEqual(doc.cover, { file: 'cover.jpg', width: 120, height: 180 });
  assert.equal(parsed.cover.ext, 'jpg');
});

await test('EPUB: a lead-in image before the first TOC anchor stays in that chapter; duplicate heading is dropped', async () => {
  const parsed = await parseEpub(path.join(EPUB_FIXTURES, 'long-epub3.epub'));
  const doc = parsed.document;
  assert.deepEqual(doc.chapters.map((c) => c.title), ['第一章 夜航', '第二章 灯影', '第三章 归岸']);
  const first = doc.chapters[0];
  assert.equal(first.blocks.length, 23);
  assert.equal(first.blocks[0].type, 'img');
  assert.equal(first.blocks[0].width, 160);
  assert.equal(first.blocks[0].height, 100);
  assert.equal(first.blocks.some((b) => b.type === 'h'), false, 'duplicate heading after the lead image should be dropped');
  assert.equal(first.charCount, 1509);
});

await test('EPUB: DRM, fixed layout, malformed archives and unsafe paths are rejected', async () => {
  await assert.rejects(() => parseEpub(path.join(EPUB_FIXTURES, 'drm.epub')), /DRM|加密/);
  await assert.rejects(() => parseEpub(path.join(EPUB_FIXTURES, 'fixed-layout.epub')), /固定版式/);
  await assert.rejects(() => parseEpub(path.join(EPUB_FIXTURES, 'not-epub.epub')), /不是有效的 EPUB/);
  await assert.rejects(() => parseEpub(path.join(EPUB_FIXTURES, 'zip-slip.epub')), /不安全的文件路径|损坏/);
});

await test('XHTML block extraction keeps meaningful spaces, drops scripts and sanitizes links', () => {
  const { blocks, anchors } = xhtmlToBlocks(`<html><body>
    <h2 id="a">第一章 启航</h2>
    <p>第一行
    第二行</p>
    <p>Hello
    world <a href="https://example.com">链接文字</a><script>evil()</script></p>
    <div id="b"><blockquote><p>引用段落</p></blockquote><ul><li>条目一</li></ul></div>
  </body></html>`);
  assert.equal(blocks[0].text, '第一章 启航');
  assert.equal(blocks[1].text, '第一行第二行');
  assert.equal(blocks[2].text, 'Hello world 链接文字');
  assert.equal(blocks[3].type, 'quote');
  assert.equal(blocks[3].text, '引用段落');
  assert.equal(blocks[4].text, '条目一');
  assert.equal(anchors.get('a'), 0);
  assert.equal(anchors.get('b'), 3);
  assert.equal(cleanText('第一章\uE000启航'), '第一章启航');
  assert.equal(cleanText('第一章 启航'), '第一章 启航');
});

await test('book model: TXT paragraphs and EPUB blocks share the same reader shape', () => {
  const txt = parseNovel(fs.readFileSync(path.join(root, 'samples/sample-yunbian.txt'), 'utf8'), '云边书店.txt');
  const normalized = ensureBlockNovel(txt);
  assert.equal(normalized.format, 'txt');
  assert.equal(normalized.chapters.length, 6);
  assert.equal(normalized.chapters[0].blocks[0].type, 'p');
  assert.equal(normalized.chapters[0].blocks[0].text, txt.chapters[0].paragraphs[0]);
  assert.equal(normalized.totalChars, txt.totalChars);
  assert.deepEqual(normalized.offsets, txt.offsets);
  getLowerCache(normalized.chapters[0]);
  assert.equal(normalized.chapters[0].lower.length, normalized.chapters[0].blocks.length);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
