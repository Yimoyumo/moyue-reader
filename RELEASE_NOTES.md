## 墨阅 1.0.1 · 安静好用的桌面 TXT 小说阅读器

本版本新增 **Windows x64** 安装包与便携版，同时继续提供 Linux x64 包。本地运行、不联网，把喜欢的文字收进一方安静的角落。

### 下载安装（Windows x64）

| 文件 | 说明 |
| --- | --- |
| `moyue-reader-setup-1.0.1.exe` | 安装版（NSIS），安装后从开始菜单或桌面打开「墨阅」 |
| `moyue-reader-1.0.1-win-x64.zip` | 免安装便携版，解压后运行 `moyue-reader.exe` |

- 支持 Windows 10 / 11 x64
- 安装版默认安装到当前用户目录，无需管理员权限；可自选安装目录，并创建开始菜单与桌面快捷方式
- 卸载入口：Windows「设置 → 应用 → 已安装的应用 → 墨阅」；卸载不会删除书架、进度与书签（保存在 `%APPDATA%\moyue-reader\`）
- Windows 包当前**未做代码签名**，首次运行可能出现 SmartScreen「Windows 已保护你的电脑」提示，请点击「更多信息 → 仍要运行」

### 下载安装（Linux x64）

| 文件 | 说明 |
| --- | --- |
| `moyue-reader_1.0.1_amd64.deb` | Debian / Ubuntu 安装包，安装后在应用菜单打开「墨阅」 |
| `moyue-reader-1.0.1-linux-x64.tar.gz` | 免安装便携版，解压后运行 `./moyue-reader/moyue-reader` |

```bash
# Debian / Ubuntu
sudo apt install ./moyue-reader_1.0.1_amd64.deb

# 免安装版
tar -xzf moyue-reader-1.0.1-linux-x64.tar.gz
./moyue-reader/moyue-reader
```

### 1.0.1 更新

- 新增 Windows x64 打包：NSIS 安装器、免安装 zip 与 `win-unpacked` 运行目录
- 新增多尺寸 Windows 图标 `build/icon.ico`（可执行文件、任务栏、快捷方式与安装器统一使用「墨阅」图标）
- 新增 Windows 打包脚本 `scripts/build-win.mjs`（`npm run build:win`）
- GitHub Releases 工作流升级为 Linux + Windows 双平台并行构建；两边都通过后统一发布四个附件
- Windows CI 运行单元测试、完整端到端测试、打包与打包版冒烟测试
- 测试脚本适配 Windows 路径与进程清理，Windows 端额外验证标题栏最大化 / 还原按钮与图标同步
- 主进程、拖放、编码识别与数据目录逻辑本身跨平台，未改变原有书架、阅读与数据格式

### 主要功能

- **书架**：按钮导入 / 批量导入 / 拖放 TXT；搜索、排序、置顶、从头开始、移除；自动生成封面
- **解析**：自动识别书名、作者、章节；过滤卷首广告并提取简介；无章节长文自动分节
- **编码**：自动识别 UTF-8、GB18030 / GBK、Big5、UTF-16 LE / BE；可手动切换且保持阅读位置
- **翻页模式**：鼠标滚轮上下滚动翻页、方向键、`PageUp/PageDown`、空格、点击页面两侧；连续滚动手势防抖
- **滚动模式**：连续上下滚动阅读
- **目录与书签**：长目录分批加载、章节筛选、书签摘录与跳转
- **全文搜索**：高亮、回车跳转、清除高亮
- **阅读设置**：5 套主题（羊皮纸 / 晨雾白 / 护眼绿 / 雾霭蓝 / 夜读）、3 种字体、字号、行距、版心、缩进
- **本地持久化**：进度、书签、设置、窗口大小自动保存；原始 TXT 文件不会被改动

### 测试

- 单元测试 22 / 22（新增 Windows 记事本风格 CRLF + UTF-16LE BOM 文本用例）
- 端到端测试 24 / 24（真实 Electron 窗口；Windows 额外增加 1 项标题栏验证）
- 真实小说回归：457 章 / 116 万字 / 545 段 44 页超长章节，全部通过
- 打包版冒烟测试在 Linux 与 Windows 构建后执行

完整说明与快捷键见仓库 [README](https://github.com/Yimoyumo/moyue-reader#readme)。许可证：MIT。
