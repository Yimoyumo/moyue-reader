# 墨阅 · MoYue Reader

安静好用的电脑端 TXT / EPUB 小说阅读器。本地运行、不联网，自动整理章节，把喜欢的文字收进一方干净的角落。

## 界面预览

| 书架 | 翻页阅读 |
| :---: | :---: |
| ![书架](docs/screenshots/shelf.webp) | ![翻页阅读](docs/screenshots/reader-paged.webp) |
| **目录与书签** | **全文搜索** |
| ![目录与书签](docs/screenshots/reader-toc.webp) | ![全文搜索](docs/screenshots/reader-search.webp) |
| **阅读设置** | **夜间主题 · 滚动阅读** |
| ![阅读设置](docs/screenshots/reader-settings.webp) | ![夜间主题 · 滚动阅读](docs/screenshots/reader-night.webp) |

> 展示用书籍均为项目自带的示例小说或测试用原创文本（截图为 TXT 阅读界面）。

## 功能

- **书架**：导入按钮、批量导入、拖放 TXT / EPUB 到窗口；支持搜索、排序、置顶、从头开始、移除
- **TXT 解析**：书名、作者、章节标题；自动过滤卷首广告并提取简介；没有章节标题的长文会自动分节
- **EPUB 支持**：支持可重排 EPUB 2 / 3；解析 OPF、目录（EPUB3 nav / EPUB2 NCX），按目录锚点拆分章节；提取封面与内嵌插图（JPG / PNG / WebP / GIF / BMP）；展示标题、引用、列表与表格文本
- **编码识别（TXT）**：自动识别 UTF-8、GB18030 / GBK、Big5、UTF-16 LE / BE；乱码时可在设置中手动切换，阅读位置保持不变
- **两种阅读方式**
  - **翻页**：左右分栏翻页；支持鼠标滚轮上下滚动翻页、`↑` `↓` `←` `→`、`PageUp` `PageDown`、空格、点击页面两侧或底栏按钮
  - **滚动**：连续上下滚动阅读
- **目录与书签**：目录筛选、长目录分批加载；书签记录章节、页码位置与摘录
- **全文搜索**：搜索全书正文与章节名，高亮结果，回车跳转，可一键清除高亮
- **阅读设置**：5 套主题（羊皮纸 / 晨雾白 / 护眼绿 / 雾霭蓝 / 夜读）、3 种字体（宋体 / 黑体 / 楷体）、字号、行距、版心宽度、段落缩进
- **持久化**：阅读进度、书签、阅读设置、窗口大小自动保存，下次打开接着读
- **隐私**：不联网；导入的 TXT / EPUB 会复制到应用本地书库，原文件不受影响；EPUB 外部图片、脚本与远程资源会被忽略

## 下载与安装

已发布的安装包可在 [GitHub Releases](https://github.com/Yimoyumo/moyue-reader/releases) 直接下载。

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| Windows x64 | `moyue-reader-setup-1.1.1.exe` | 安装版（NSIS），安装后从开始菜单或桌面启动「墨阅」 |
| Windows x64 | `moyue-reader-1.1.1-win-x64.zip` | 免安装便携版，解压后运行 `moyue-reader.exe` |
| Linux x64 | `moyue-reader_1.1.1_amd64.deb` | Debian / Ubuntu 安装包，安装后从应用菜单启动「墨阅」 |
| Linux x64 | `moyue-reader-1.1.1-linux-x64.tar.gz` | 免安装便携版，解压后运行 `./moyue-reader/moyue-reader` |

### Windows（Windows 10 / 11 x64）

- **安装版**：运行 `moyue-reader-setup-1.1.1.exe`，默认安装到当前用户目录，无需管理员权限；可自选安装目录，并创建开始菜单与桌面快捷方式。卸载入口在「设置 → 应用 → 已安装的应用 → 墨阅」。
- **便携版**：解压 `moyue-reader-1.1.1-win-x64.zip` 后直接运行其中的 `moyue-reader.exe`。
- 当前 Windows 包**未做代码签名**，首次运行可能出现 SmartScreen「Windows 已保护你的电脑」提示，点击「更多信息 → 仍要运行」即可。安装/卸载不会删除书架与阅读记录（保存在 `%APPDATA%\moyue-reader\`）。
- 阅读排版优先使用系统自带的宋体（SimSun）、微软雅黑（Microsoft YaHei）与楷体（KaiTi）；不同系统字体下的分页会与 Linux 截图略有差异。

### Linux（x64）

```bash
# Debian / Ubuntu
sudo apt install ./moyue-reader_1.1.1_amd64.deb

# 或者免安装运行
tar -xzf moyue-reader-1.1.1-linux-x64.tar.gz
./moyue-reader/moyue-reader
```

> 便携版通过 `moyue-reader` 启动脚本运行。脚本在系统未安装 SUID 沙箱时会自动附加 `--no-sandbox`，保证在没有 root 权限的机器上也能直接启动；`.deb` 安装后会自动配置 Chromium 沙箱并优先使用沙箱。

## 快捷键

| 操作 | 翻页模式 | 滚动模式 |
| --- | --- | --- |
| 上一页 / 下一页 | `←` `↑` / `→` `↓`、`PageUp` / `PageDown`、`Shift+空格` / `空格`、**鼠标滚轮上下**、点击页面左右两侧 | 鼠标滚轮、`↑` `↓`、`PageUp` `PageDown`、空格 |
| 上一章 / 下一章 | `←` 到章首再往前、`→` 到章末再往后、底栏按钮 | `←` / `→`、底栏按钮、章末按钮 |
| 章首 / 章末 | `Home` / `End` | `Home` / `End`（章首 / 章末） |
| 目录 / 书签 | 右上角「目录」 | 同左 |
| 搜索全书 | `Ctrl+F` | `Ctrl+F` |
| 添加 / 移除当前位置书签 | `Ctrl+B` | `Ctrl+B` |
| 放大 / 缩小字号 | `Ctrl+=` / `Ctrl+-` | 同左 |
| 返回书架 | `Esc` 或标题栏「← 书架」 | 同左 |
| 导入 TXT / EPUB（书架） | `Ctrl+O`，或把文件拖进窗口 | — |

## 数据保存位置

- **Linux**：`~/.config/moyue-reader/`
- **Windows**：`%APPDATA%\moyue-reader\`
- **macOS**：`~/Library/Application Support/moyue-reader/`

其中 `library/library.json` 保存书目、进度、书签与编码信息；`library/books/` 保存导入的 TXT / EPUB 副本；`library/cache/` 保存 EPUB 解析缓存（正文块、封面与插图）。删除某本书会同时移除副本、缓存与记录，不会动你原来的文件。

设置通过 `MOYUE_DATA_DIR=/some/path` 环境变量可重定向到其他目录（测试时使用）。

## 从源码运行

需要 Node.js 22+（开发环境为 Node 26）和 npm。

```bash
npm install
npm start                 # Windows / 已配置好沙箱的 Linux 桌面环境
npm run start:no-sandbox  # 无 SUID 沙箱的 Linux 开发机或容器
```

首次启动会自动在书架放入一本示例小说《云边书店》。Electron 45 在首次运行或打包时才会下载对应平台的运行时二进制，这一步需要能访问 Electron 下载源；网络较慢时可设置镜像：

```bash
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" npm install
```

### 测试

```bash
npm test                                      # 单元测试 + 完整端到端测试（30 个场景；Windows 额外验证标题栏最大化）
npm run test:unit                             # 仅单元测试（含 EPUB 解析与安全用例）
npm run test:e2e                              # 仅端到端测试（含 TXT 与 EPUB）
node tests/regression.test.js "/path/to/任意小说.txt"   # 对真实 TXT 做完整回归（不改原文件）
npm run test:packaged                         # 对 dist/ 下的打包版做 TXT + EPUB 冒烟测试（需先打包）
```

端到端测试与真实小说回归测试会启动真实的 Electron 窗口，通过界面操作验证导入、编码、翻页、滚轮、目录、搜索、书签、设置与持久化；EPUB 场景覆盖封面、分块排版、内嵌插图、DRM/固定版式拒绝与缓存清理。

### 重新打包（Linux）

```bash
npm run build:linux
```

脚本会使用 `node_modules/electron/dist` 中已安装的 Electron 运行时，把 `src/`、示例书、生产 `package.json` 及生产依赖（`dependencies`）打进 `resources/app.asar`，生成：

- `dist/moyue-reader_<version>_amd64.deb`
- `dist/moyue-reader-<version>-linux-x64.tar.gz`
- `dist/moyue-reader/`（解压后的运行目录）

### 重新打包（Windows）

```bash
npm run build:win          # 完整打包：NSIS 安装器 + 便携 zip + win-unpacked 目录
npm run build:win -- --dir # 仅生成 dist/win-unpacked/，用于测试
```

Windows 包使用 `electron-builder` 构建，图标来自 `build/icon.ico`，产物生成在 `dist/`：

- `dist/moyue-reader-setup-<version>.exe`（NSIS 安装器，中文 / 英文界面，可自选安装目录）
- `dist/moyue-reader-<version>-win-x64.zip`（免安装便携版）
- `dist/win-unpacked/moyue-reader.exe`（解压后的运行目录）

建议在 Windows 本机或 GitHub Actions 的 `windows-latest` 上打包。在 Linux / macOS 上仅生成解压目录（`npm run build:win -- --dir`）不需要 Wine；生成 NSIS 安装器需要系统已安装 Wine（`wine` 命令在 PATH 中，例如 `sudo apt install wine64`）。发布工作流（`.github/workflows/release.yml`）会在推送 `v*` 标签时并行构建 Linux 与 Windows 包：Linux 运行单元测试，Windows 运行单元测试、端到端测试、打包和打包版冒烟测试，两者都通过后统一创建或更新 GitHub Release。

Windows 包当前未签名；如果以后配置了代码签名证书，可在工作流中通过 `CSC_LINK` / `CSC_KEY_PASSWORD` 启用签名。未签名时无需设置，工作流已关闭证书自动探测。便携版和安装版都不会注册 `.txt` / `.epub` 文件关联，也不会抢占系统默认打开方式；可将 TXT / EPUB 拖进窗口或通过应用内「导入」添加书籍。

## 项目结构

```
moyue-reader/
├── package.json                 # 脚本、依赖与 electron-builder 的 Windows 打包配置
├── build/icon.ico               # Windows 可执行文件 / 安装器 / 快捷方式图标（多尺寸）
├── src/
│   ├── main/
│   │   ├── main.cjs             # Electron 主进程：窗口、IPC、书库、EPUB 缓存与本地资源协议
│   │   └── books/               # EPUB 解析：zip.cjs / html.cjs / epub.cjs
│   ├── preload/preload.cjs      # 安全桥接 window.api
│   └── renderer/
│       ├── index.html           # 界面结构 + SVG 图标
│       ├── styles.css           # 全部样式与 5 套阅读主题
│       └── js/
│           ├── app.js           # 书架、导入、弹层、窗口/视图控制
│           ├── book-model.js    # TXT 段落 / EPUB 块模型统一
│           ├── reader.js        # 阅读器：分页、滚动、目录、搜索、书签、设置
│           ├── parser.js        # TXT 章节解析、简介提取、段落整理
│           ├── encoding.js      # UTF-8 / GBK / Big5 / UTF-16 检测与解码
│           ├── covers.js        # EPUB 封面与程序化封面（8 套配色 × 6 种图案）
│           ├── config.js        # 阅读设置与主题配置
│           └── util.js          # 通用工具
├── samples/sample-yunbian.txt   # 示例小说
├── docs/screenshots/            # README 界面展示图
├── scripts/
│   ├── build-linux.mjs          # Linux 打包脚本（deb + tar.gz + 运行目录）
│   └── build-win.mjs            # Windows 打包脚本（electron-builder：NSIS + zip）
└── tests/
    ├── unit.test.js             # 解析、编码、位置换算、EPUB 解析与安全单测
    ├── e2e.test.js              # 30 个端到端场景（Windows 额外验证标题栏）
    ├── regression.test.js       # 任意真实 TXT 回归脚本
    ├── packaged-smoke.mjs       # Linux / Windows 打包版 TXT + EPUB 冒烟测试
    └── fixtures/                # GBK / Big5 测试文本 + epub/ 测试用 EPUB
```

## 说明与限制

- **TXT**：支持 `.txt`（UTF-8 / GBK / GB18030 / Big5 / UTF-16）；自动识别编码，单文件上限 250 MB
- **EPUB**：支持可重排 EPUB 2 / 3（`.epub`），单文件上限 250 MB；解析包内 OPF、nav / NCX 目录、章节、封面与 JPG / PNG / WebP / GIF / BMP 插图
- **EPUB 暂不支持**：DRM / 正文加密、固定版式（漫画 / 杂志）、SVG 与远程图片、音视频、出版社 CSS / 字体、竖排与脚注跳转；遇到 DRM 或固定版式会给出明确提示
- EPUB 的原始 XHTML 不会直接进入渲染层：正文被清洗为段落、标题、引用、图片等内容块，行内样式（加粗 / 斜体等）第一版拍平为纯文本；EPUB 不显示 TXT 的编码切换项
- EPUB 解析与缓存全部在本地完成，不发起任何网络请求；外部链接仅保留文字
- 阅读方式以整章为单位加载；上万段的超长章节也能正常分页（实测 545 段、44 页流畅翻页与检索）
- 当前提供 Linux x64 与 Windows x64 两种打包目标；macOS 未打包，但 `src/` 代码本身不依赖特定平台
- Windows 版使用系统自带中文字体（微软雅黑 / 宋体 / 楷体），在缺少这些字体的系统上会回退到默认字体，分页位置可能与 Linux 版略有差异
- Linux 桌面如果缺少中文字体，建议安装 `fonts-noto-cjk`（Debian / Ubuntu 包已列为推荐依赖），否则会回退到系统默认字体
- 默认不注册 `.txt` / `.epub` 文件关联，不会抢占系统默认的打开方式；可将文件拖进窗口或通过应用内「导入」添加书籍

## License

MIT
