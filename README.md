# Zoom Into Section Peng

Open and navigate editable sections of an Obsidian note, while the outline tab keeps its own fold state, cursor, and scroll position. The zoom tab only auto-expands the node it is currently showing.

从大纲标签打开笔记中的一个 Section，在 Zoom 标签里直接编辑同一份源笔记。大纲标签保留自己的折叠、光标和滚动位置，Zoom 标签的自动展开只作用于当前标签。

## Requirements

| | |
| :--- | :--- |
| Obsidian | **1.15.1** or newer |
| Platform | **Desktop only** (verified on macOS; Windows and Linux are untested) |
| Mode | **Live Preview** or **Reading view** for the `⌘`-click entry point |
| Sources | Markdown tabs, **Canvas file cards** (edit and preview), and **pop-out windows** |

## Install with BRAT

[BRAT](https://github.com/TfTHacker/obsidian42-brat) installs the plugin directly from this repository and keeps it updated from GitHub Releases.

1. Install and enable **BRAT** from Obsidian's Community plugins.
2. Open the command palette and run **BRAT: Add a beta plugin for testing**.
3. Enter `TheodorePeng/obsidian-zoom-into-section-peng`.
4. Enable **Zoom Into Section Peng** in Settings → Community plugins.

**Manual install**: download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/TheodorePeng/obsidian-zoom-into-section-peng/releases/latest) into `<vault>/.obsidian/plugins/zoom-into-section-peng/`, then reload Obsidian.

## 通过 BRAT 安装

[BRAT](https://github.com/TfTHacker/obsidian42-brat) 可以直接从这个仓库安装插件，并通过 GitHub Release 保持更新。

1. 在 Obsidian 的社区插件中安装并启用 **BRAT**。
2. 打开命令面板，运行 **BRAT: Add a beta plugin for testing**。
3. 输入 `TheodorePeng/obsidian-zoom-into-section-peng`。
4. 在「设置 → 社区插件」中启用 **Zoom Into Section Peng**。

**手动安装**：从[最新发布](https://github.com/TheodorePeng/obsidian-zoom-into-section-peng/releases/latest)下载 `main.js`、`manifest.json`、`styles.css`，放入 `<vault>/.obsidian/plugins/zoom-into-section-peng/`，然后重新加载 Obsidian。

> BRAT 的行为可能随版本变化。若上述步骤与实际界面不一致，请以官方 [BRAT 仓库](https://github.com/TfTHacker/obsidian42-brat) 和 [开发者指南](https://tfthacker.com/brat-developers) 为准。

## Update

In BRAT, run **Check for updates to all beta plugins**, or enable auto-update. Each update is fetched from the release assets of the newest GitHub Release. Version and `minAppVersion` come from the released `manifest.json`.

## 更新

在 BRAT 中运行 **Check for updates to all beta plugins**，或开启自动更新。每次更新都取自最新 GitHub Release 的发布资产，版本号与 `minAppVersion` 以发布版 `manifest.json` 为准。

## Usage

- **Open a zoom tab**: in Live Preview, hold `⌘` and click a bullet's or heading's fold arrow. You can also place the cursor inside a node and run **Open section in zoom tab**.
- **Reading view**: hold `⌘` and click an unordered list bullet, heading text, or its fold control. The original tab stays in Reading view.
- **Canvas**: the same gesture works in the rendered preview of a card that references a whole Markdown file. In edit mode, use the list marker, fold arrow, or **Open section in zoom tab** with one editing card selected.
- **Pop-out windows**: zoom tabs, the right-split pane, and `⌘`-click all work in a pop-out window. Each window keeps its own right-split pane, so a split created in the main window is not reused in the pop-out one.
- **Tab location**: set **Default Zoom Tab location** in the plugin settings to open in the same tab group or in a right split. The commands **Open section in current tab group** and **Open section in right split** override it once. Opening the same section again in the same group switches to the existing tab.
- **Navigate**: the breadcrumb at the top of the zoom tab shows the note name, the parent chain, and the current node. Click a parent to widen the editable range in place, or click the note name to restore the whole note in the current tab. The current node is plain text and shows its full label on hover; a path wider than the bar scrolls horizontally, and focusing a parent scrolls it into view. Link syntax in a label is shown as its visible text. Same-named nodes are distinguished by line number, and the zoom tab's own title uses the same visible label with the file path and line on hover.
- **Edit**: `⌘A` selects the whole section, and the entry node itself stays editable. If the entry node is deleted or the structure shifts so the range cannot be located reliably, the tab falls back to showing the full note.
- **Fold same-level sections**: in Source mode, place the cursor in a heading or bullet and run **Toggle same-level folds in branch** to fold or unfold the siblings under the same parent, or **Toggle same-level folds in note** to do it across the whole note. Headings without body text stay unfolded. When every member is already folded, running the command again unfolds the whole group.
- **State**: zoom state is per session. After a restart Obsidian may restore open zoom tabs as ordinary Markdown tabs.

## 使用

- **打开 Zoom 标签**：在 Live Preview 中按住 `⌘` 点击无序列表标记或标题的折叠箭头；也可以将光标放在 node 内，运行 **Open section in zoom tab**。
- **阅读视图**：在普通 Markdown 标签页中按住 `⌘` 点击无序列表标记、标题文字或标题折叠控件，原标签保持阅读模式。
- **Canvas**：预览引用整篇 Markdown 的文件卡片时，可用同样的手势。进入卡片编辑状态后，可以点击列表标记或折叠箭头，也可以选中正在编辑的那张卡片并运行 **Open section in zoom tab**。
- **弹出窗口**：Zoom 标签、右侧分栏和 `⌘` 点击在弹出窗口中同样可用。每个窗口维护自己的右侧分栏，主窗口建立的分栏不会被弹出窗口复用。
- **标签位置**：在插件设置的 **Default Zoom Tab location** 中选择与大纲标签同组或右侧分栏。**Open section in current tab group** 和 **Open section in right split** 可单次指定位置。同一标签组重复打开同一个 Section 时，会切换到已有标签。
- **切换 Section**：Zoom 标签顶部的面包屑显示笔记名、父层和当前 node。点击父层可以原地扩大编辑范围，点击笔记名则在当前标签恢复整篇笔记。当前 node 为纯文本，悬停显示完整标题；路径超出栏宽时横向滚动，聚焦某一层会把它滚入可见范围。标签中的行内链接显示为可见文字。同名 node 用行号区分，Zoom 标签自身的标题也使用同样的可见文字，并在悬停时显示文件路径与行号。
- **编辑**：`⌘A` 选择整个 Section，入口 node 本身也可编辑。若入口被删除或结构变化导致范围无法可靠定位，标签会回退为显示完整笔记。
- **折叠同层 Section**：在源码模式下将光标放在某个标题或列表项内，运行 **Toggle same-level folds in branch** 可折叠或展开同一父层下的同级节点，**Toggle same-level folds in note** 则作用于全篇。没有正文的标题保持展开。整组都已折叠时再次执行，会全部展开。
- **状态**：Zoom 状态按本次会话管理。重启后 Obsidian 有可能把已打开的标签恢复为普通 Markdown 标签。

## Development

```sh
npm ci
npm run lint
npm test
npm run build
```

Artifacts are `main.js`, `manifest.json`, and `styles.css`. The scaffold comes from the official Sample Plugin at commit `07ceb81d1fb3384af611ebf665a1ec42a7e5926d`. Section range parsing uses Lezer Markdown; see [third-party notices](THIRD-PARTY-NOTICES.md).

## 本地开发

```sh
npm ci
npm run lint
npm test
npm run build
```

产物为 `main.js`、`manifest.json` 和 `styles.css`。开发脚手架来自官方 Sample Plugin 的提交 `07ceb81d1fb3384af611ebf665a1ec42a7e5926d`。范围解析使用 Lezer Markdown，许可见[第三方声明](THIRD-PARTY-NOTICES.md)。

## Testing record

Acceptance evidence, tested environments, and re-run steps are in the [acceptance record](docs/acceptance.md).

The hand-run record covers **0.2.0**. Automated checks have been extended since and pass at **0.2.3**, but the Canvas file cards and pop-out windows added in **0.2.1**, the Reading view entry point added in **0.2.2**, and the same-level fold commands added in **0.2.3**, have not been verified by hand yet.

验收证据、测试环境与重跑步骤见[验收记录](docs/acceptance.md)。

该记录的人工验收范围是 **0.2.0**。自动化测试此后持续扩充，在 **0.2.3** 上通过；但 **0.2.1** 引入的 Canvas 文件卡片与弹出窗口、**0.2.2** 新增的阅读视图入口，以及 **0.2.3** 新增的同层折叠命令，尚未人工复测。

## License

0BSD. Third-party attributions are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
