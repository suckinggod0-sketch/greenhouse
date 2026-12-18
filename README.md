# 温室 · Greenhouse

**用本地文件管理论文、精读记录和研究想法。** 温室把同一篇论文的多次精读放在一起。写综述时，可以把几篇论文并排比较，点回当时记录的依据。

[下载 Windows x64 安装包](https://github.com/suckinggod0-sketch/greenhouse/releases/latest) · [报告问题](https://github.com/suckinggod0-sketch/greenhouse/issues) · [MIT 许可证](LICENSE)

![温室鸟瞰，使用示例文献展示研究方向与论文的关联](overview.png)

## 安装与开始使用

1. 打开 [Releases](https://github.com/suckinggod0-sketch/greenhouse/releases)，下载文件名以 `-setup.exe` 结尾的安装包。下载和使用软件都不需要登录 GitHub。
2. 核对发布页的 SHA-256，再运行安装程序。首次使用建议先建一个空文件夹试用，接入已有笔记前请备份。
3. 在论文库中整理文献，打开一篇论文，写下问题或想法。用 `Ctrl + K` 可以跨文献检索。
4. 打开「横向对比」，查看不同论文的立论、方法和精读来源。也可以在研究方向的白板上把想法与文献连起来。

当前提供 **Windows x64** 安装包，尚未提供 macOS 版。3.0.1 安装包使用发布者「小红女士」的自签名证书，Windows 可能显示未知发布者。请核对下载来源，不要为此安装根证书或关闭系统防护。可以在下载目录用 PowerShell 校验文件。

```powershell
Get-FileHash .\greenhouse-3.0.1-setup.exe -Algorithm SHA256
```

## 资料与显示

- 笔记保存在自己的电脑上。应用不内置云同步或 AI 接口。若要把问题复制到第三方服务，请先检查内容。
- 「鸟瞰」提供星图网络、3D 知识树和狂野符文。截图中的温室植物、林地物候、论文、精读、问题和想法均为虚构的界面测试案例，实际显示取决于自己的资料库。
- 默认建议使用自动画质。高或超高档可在「鸟瞰」选择狂野符文，点击球体尖角逐层查看研究方向、论文和精读。背景在「设置 → 背景与玻璃」独立选择。

## 参与开发

桌面端使用 Electron、React、TypeScript 和 Three.js。已在 Windows x64、Node.js 24、pnpm 9.15.9 下验证。请在项目目录运行以下命令。

```powershell
cd desktop
pnpm.cmd install --frozen-lockfile
pnpm.cmd run dev
```

开发时请使用测试资料库。若本机已安装温室，请留意应用数据目录和笔记目录，避免改动正式资料。运行测试和构建 Windows 安装包可使用以下命令。

```powershell
pnpm.cmd run typecheck
pnpm.cmd test
pnpm.cmd run package:win
```

构建结果位于 `desktop/dist/`。首次安装依赖和打包需要联网下载工具。公开仓库默认构建未签名的程序，发布者的签名私钥不随源码分发。

| 目录 | 用途 |
| --- | --- |
| [desktop/src/main](desktop/src/main) | 文件读写、笔记库与窗口管理 |
| [desktop/src/preload](desktop/src/preload) | 桌面端与页面的接口 |
| [desktop/src/renderer/src/greenhouse-v2](desktop/src/renderer/src/greenhouse-v2) | 论文库、精读、白板、知识图与背景 |
| [desktop/tests](desktop/tests) | 功能与交互回归测试 |

欢迎提交 Issue 或 Pull Request。报告问题时请说明 Windows 版本、温室版本、复现步骤和预期结果。请隐去个人路径、论文正文、未发表的想法和登录信息。

## 许可

© 2026 小红女士。项目自有代码采用 [MIT 许可证](LICENSE)，允许使用、修改、商业使用和再发布，分发时请保留版权和许可声明。第三方组件及 MiSans 字体各自遵循原许可，详见 [第三方说明](desktop/THIRD_PARTY_NOTICES.md) 和 [随附许可](desktop/licenses)。
