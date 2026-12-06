import { EditorView } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import type { Text } from '@codemirror/state';
import { editorInfoField, editorLivePreviewField, MarkdownView, Notice, setTooltip, View, WorkspaceTabs, WorkspaceWindow } from 'obsidian';
import type { App, TAbstractFile, TFile, WorkspaceContainer, WorkspaceLeaf } from 'obsidian';
import { canvasPreviewSource, canvasSource } from './canvas-source';
import { previewClickTarget, previewSection } from './preview-source';
import type { PreviewMode } from './preview-source';
import { codeMirror, isolateFolds } from './fold-isolation';
import type { FoldIsolation } from './fold-isolation';
import { findSection, isSectionDescendant, sameSection, sectionAncestors, sectionDisplayLabel } from './sections';
import type { Section } from './sections';
import type { OpeningLocation } from './settings';
import { protectEdits, refreshBreadcrumbs, revealSection, setZoomSection, zoomSection, zoomTooltipOptions } from './zoom-editor';

interface ZoomTab {
	container: WorkspaceContainer;
	group: WorkspaceTabs;
	leaf: WorkspaceLeaf;
	view: MarkdownView;
	file: TFile;
	editor: EditorView;
	outline?: MarkdownView;
	foldIsolation: FoldIsolation;
	releaseEdits: () => void;
	header?: { title: HTMLElement; label: HTMLElement; nativeTitle: string | null; tooltip: string };
}

interface ZoomSource {
	leaf: WorkspaceLeaf;
	file: TFile;
	doc: Text;
	section: Section;
	outline?: MarkdownView;
	isCurrent: (destination?: WorkspaceLeaf) => boolean;
	fileMatches?: () => Promise<boolean>;
}

export class ZoomTabs {
	private readonly tabs = new Map<WorkspaceLeaf, ZoomTab>();
	private readonly splitGroups = new Map<WorkspaceContainer, WorkspaceTabs>();
	private requests = Promise.resolve();
	private disposed = false;

	constructor(private readonly app: App) {}

	private sourceContainer(leaf: WorkspaceLeaf): WorkspaceContainer | undefined {
		if (!(leaf.parent instanceof WorkspaceTabs)) return;
		const container = leaf.getContainer();
		if (leaf.getRoot() !== this.app.workspace.rootSplit && !(container instanceof WorkspaceWindow)) return;
		const { containerEl } = leaf.view;
		if (container.win.closed || !containerEl.isConnected || containerEl.ownerDocument !== container.doc) return;
		return container;
	}

	private markdownSource(
		view: MarkdownView, editor: EditorView, position: number, exactLine = false,
	): ZoomSource | undefined {
		const { leaf, file } = view;
		if (!file || !this.sourceContainer(leaf)
			|| !editor.state.field(editorLivePreviewField, false)) return;
		const doc = editor.state.doc;
		const parent = editor.state.field(zoomSection, false);
		const tab = this.tabs.get(leaf);
		const section = findSection(doc, position, exactLine);
		if (!section || (tab && (!parent || !isSectionDescendant(section, parent)))) return;

		return {
			leaf, file, doc, section,
			outline: tab ? tab.outline : view,
			isCurrent: () => leaf.view === view && view.file === file && codeMirror(view.editor) === editor
				&& editor.state.field(editorLivePreviewField, false) === true && editor.state.doc.eq(doc)
				&& this.tabs.get(leaf) === tab && editor.state.field(zoomSection, false) === parent,
		};
	}

	private canvasZoomSource(leaf: WorkspaceLeaf, hit?: { editor: EditorView; position: number }): ZoomSource | undefined {
		const card = canvasSource(leaf);
		if (!card || (hit && card.editor !== hit.editor)) return;
		const { file, doc } = card;
		const section = findSection(doc, hit?.position ?? card.position, true);
		if (!section) return;

		return this.filePreviewZoomSource(leaf, file, doc, section, card.isCurrent);
	}

	private filePreviewZoomSource(
		leaf: WorkspaceLeaf, file: TFile, doc: Text, section: Section, isCurrent: (afterOpen: boolean) => boolean,
	): ZoomSource {
		const workspace = this.app.workspace;
		const outlines = workspace.getLeavesOfType('markdown').filter(candidate => candidate.view instanceof MarkdownView
			&& candidate.view.file === file && candidate.view.getMode() === 'source' && !this.tabs.has(candidate));
		const outline = outlines.find(candidate => candidate.getContainer() === leaf.getContainer()) ?? outlines[0];
		return {
			leaf, file, doc, section,
			outline: outline?.view instanceof MarkdownView ? outline.view : undefined,
			isCurrent: destination => {
				const active = workspace.getActiveViewOfType(View)?.leaf;
				return (active === leaf || (!!destination && active === destination))
					&& isCurrent(!!destination);
			},
			fileMatches: async () => (await this.app.vault.read(file)).replace(/\r\n?/g, '\n') === doc.toString(),
		};
	}

	private previewZoomSource(target: Element): ZoomSource | undefined {
		const control = target.closest('button, select, textarea, [contenteditable="true"], [role="button"], .task-list-item-checkbox');
		if (control && !control.matches('.heading-collapse-indicator')) return;
		const leaf = this.app.workspace.getActiveViewOfType(View)?.leaf;
		if (!leaf || !this.sourceContainer(leaf)) return;
		const view = leaf.view;
		if (view instanceof MarkdownView) {
			const file = view.file;
			const mode = view.previewMode as PreviewMode;
			if (!file || view.getMode() !== 'preview') return;
			const hit = previewSection(mode, view.contentEl, target);
			if (!hit) return;
			return this.filePreviewZoomSource(leaf, file, hit.doc, hit.section, afterOpen =>
				leaf.view === view && view.file === file && view.getMode() === 'preview'
				&& view.previewMode === mode && hit.isCurrent(afterOpen));
		}
		const hit = canvasPreviewSource(leaf, target);
		return hit ? this.filePreviewZoomSource(leaf, hit.file, hit.doc, hit.section, hit.isCurrent) : undefined;
	}

	command(checking: boolean, location: OpeningLocation): boolean {
		const workspace = this.app.workspace;
		const leaf = workspace.getActiveViewOfType(View)?.leaf;
		if (!leaf || !this.sourceContainer(leaf)) return false;

		let source: ZoomSource | undefined;
		if (leaf.view instanceof MarkdownView) {
			const editor = codeMirror(leaf.view.editor);
			if (editor) source = this.markdownSource(leaf.view, editor, editor.state.selection.main.head);
		} else {
			source = this.canvasZoomSource(leaf);
		}
		if (!source) return false;
		if (!checking) this.open(source, location);
		return true;
	}

	handleClick(event: MouseEvent, location: OpeningLocation, iframeEditor?: EditorView): void {
		if (this.disposed || !event.metaKey || event.altKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		const node = event.target as Node | null;
		if (node?.nodeType !== Node.ELEMENT_NODE) return;
		const target = node as Element;
		if (target.closest('a, input, [role="checkbox"]')) return;

		const marker = target.closest('.list-bullet, .cm-formatting-list-ul, .cm-fold-indicator');
		const line = marker?.closest('.cm-line');
		const root = line?.closest('.cm-editor');
		if (!marker || !line || !root) {
			if (iframeEditor) return;
			const hit = previewClickTarget(target, event.clientX, event.clientY);
			const source = hit && this.previewZoomSource(hit);
			if (!source) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			this.open(source, location);
			return;
		}
		if (iframeEditor && iframeEditor.dom !== root) return;
		const editor = iframeEditor ?? EditorView.findFromDOM(root as HTMLElement);
		if (!editor) return;

		const position = editor.posAtDOM(line);
		let source: ZoomSource | undefined;
		if (iframeEditor) {
			const leaf = this.app.workspace.getActiveViewOfType(View)?.leaf;
			if (leaf && this.sourceContainer(leaf)) source = this.canvasZoomSource(leaf, { editor, position });
		} else {
			const view = editor.state.field(editorInfoField, false);
			if (view instanceof MarkdownView) source = this.markdownSource(view, editor, position, true);
		}
		if (!source) return;
		if (marker.classList.contains('cm-fold-indicator')) {
			// Obsidian can place the fold indicator over the bullet marker.
			const plugins = (this.app as App & { plugins?: { enabledPlugins?: ReadonlySet<string> } }).plugins;
			if (plugins?.enabledPlugins?.has('recursive-fold')) return;
		} else if (source.section.kind !== 'bullet') return;

		event.preventDefault();
		event.stopImmediatePropagation();
		this.open(source, location);
	}

	private open(source: ZoomSource, location: OpeningLocation): void {
		const { leaf } = source;
		const sourceGroup = leaf.parent;
		const container = this.sourceContainer(leaf);
		if (!container || !(sourceGroup instanceof WorkspaceTabs)) return;

		this.enqueue(async () => {
			await this.openTab(source, location, sourceGroup, container);
		});
	}

	noteName(editor: EditorView): string {
		return this.tabFor(editor)?.file.basename ?? 'Note';
	}

	navigate(editor: EditorView, section: Section | null): void {
		const current = editor.state.field(zoomSection, false);
		const tab = this.tabFor(editor);
		if (!current || !tab) return;

		this.enqueue(() => {
			this.checkLayout();
			if (this.tabs.get(tab.leaf) !== tab || editor.state.field(zoomSection, false) !== current) return;
			if (!section) {
				this.release(tab);
				editor.focus();
				return;
			}
			if (!sectionAncestors(editor.state.doc, current).includes(section)) return;
			const existing = this.findTab(tab.group, tab.file, editor.state.doc, section);
			if (existing) {
				this.app.workspace.setActiveLeaf(existing.leaf, { focus: true });
				return;
			}

			revealSection(editor, section);
			this.labelTabs();
			editor.focus();
		});
	}

	refreshFile(file: TAbstractFile): void {
		this.checkLayout();
		for (const tab of this.tabs.values()) {
			if (tab.file === file) tab.editor.dispatch({ effects: refreshBreadcrumbs.of(null) });
		}
	}

	private enqueue(action: () => void | Promise<void>): void {
		this.requests = this.requests.then(async () => {
			if (!this.disposed) await action();
		}).catch((error: unknown) => {
			if (!this.disposed) new Notice(error instanceof Error ? error.message : 'Could not open the zoom tab.');
		});
	}

	private tabFor(editor: EditorView): ZoomTab | undefined {
		return [...this.tabs.values()].find(tab => tab.editor === editor);
	}

	checkLayout(): void {
		if (!this.tabs.size && !this.splitGroups.size) return;
		const leaves = new Set<WorkspaceLeaf>();
		const groups = new Set<WorkspaceTabs>();
		this.app.workspace.iterateAllLeaves(leaf => {
			leaves.add(leaf);
			if (leaf.parent instanceof WorkspaceTabs) groups.add(leaf.parent);
		});
		for (const [container, group] of this.splitGroups) {
			if (!groups.has(group) || group.getContainer() !== container) this.splitGroups.delete(container);
		}
		for (const tab of this.tabs.values()) {
			if (!leaves.has(tab.leaf) || tab.leaf.view !== tab.view || tab.view.file !== tab.file
				|| tab.leaf.parent !== tab.group || tab.leaf.getContainer() !== tab.container
				|| tab.view.getMode() !== 'source'
				|| !tab.editor.state.field(editorLivePreviewField, false)) this.release(tab);
		}
		this.labelTabs();
	}

	closeWindow(container: WorkspaceContainer): void {
		this.splitGroups.delete(container);
		for (const tab of this.tabs.values()) {
			if (tab.container === container) this.release(tab);
		}
	}

	update(update: ViewUpdate, exited: boolean): void {
		const editor = update.view;
		const tab = this.tabFor(editor);
		if (!tab) return;
		tab.foldIsolation.update(update);
		if (exited) {
			// Restoring native folding dispatches a new transaction.
			queueMicrotask(() => {
				if (this.tabs.get(tab.leaf) !== tab || editor.state.field(zoomSection, false)) return;
				this.release(tab);
				if (update.docChanged) new Notice('The node changed. Showing the full note.');
			});
		} else if (update.docChanged) {
			this.labelTabs();
		}
	}

	dispose(): void {
		this.disposed = true;
		this.splitGroups.clear();
		for (const tab of this.tabs.values()) this.release(tab);
	}

	private findTab(group: WorkspaceTabs | undefined, file: TFile, doc: Text, section: Section): ZoomTab | undefined {
		if (!group) return undefined;
		for (const entry of this.tabs.values()) {
			if (entry.group !== group || entry.file !== file) continue;
			const current = entry.editor.state.field(zoomSection, false);
			if (!current) continue;
			if (!entry.editor.state.doc.eq(doc)) throw new Error('The note is syncing. Try again.');
			if (sameSection(current, section)) return entry;
		}
		return undefined;
	}

	private async openTab(
		source: ZoomSource, location: OpeningLocation, sourceGroup: WorkspaceTabs, container: WorkspaceContainer,
	): Promise<void> {
		const { doc, file, section, outline } = source;
		const sourceIsCurrent = (destination?: WorkspaceLeaf) => !this.disposed && source.leaf.parent === sourceGroup
			&& this.sourceContainer(source.leaf) === container && source.isCurrent(destination);
		if (source.fileMatches && !await source.fileMatches()) throw new Error('The note is syncing. Try again.');
		if (!sourceIsCurrent()) throw new Error('The note or tab group changed. Select the node again.');
		this.checkLayout();
		const destination = location === 'same-group' ? sourceGroup : this.splitGroups.get(container);
		const existing = this.findTab(destination, file, doc, section);
		const workspace = this.app.workspace;
		if (existing) {
			workspace.setActiveLeaf(existing.leaf, { focus: true });
			return;
		}

		// Workspace 1.15.1 accepts a tab group here at runtime.
		const group = destination as (WorkspaceTabs & { children: WorkspaceLeaf[] }) | undefined;
		const leaf = group
			? workspace.createLeafInParent(group, group.children.length)
			: workspace.createLeafBySplit(source.leaf, 'vertical');
		try {
			if (leaf.getContainer() !== container || (!destination && leaf.parent === sourceGroup)) {
				throw new Error('Could not open the zoom tab in this window.');
			}
			await leaf.openFile(file, { active: false, state: { mode: 'source', source: false } });
			if (source.fileMatches && !await source.fileMatches()) throw new Error('The note is syncing. Try again.');
			if (this.disposed) {
				leaf.detach();
				return;
			}
			const view = leaf.view;
			const target = view instanceof MarkdownView ? codeMirror(view.editor) : undefined;
			if (!(view instanceof MarkdownView) || view.file !== file || !target?.state.doc.eq(doc)
				|| !sourceIsCurrent(leaf) || leaf.getContainer() !== container
				|| !target.state.field(editorLivePreviewField, false) || !(leaf.parent instanceof WorkspaceTabs)
				|| (destination && leaf.parent !== destination)) {
				throw new Error('The source editor changed. Select the node again.');
			}
			const foldIsolation = isolateFolds(this.app, view, file, outline);
			if (!foldIsolation) throw new Error('Independent folding is unavailable in this version.');

			const releaseEdits = protectEdits(target);
			if (!releaseEdits) {
				foldIsolation.release();
				throw new Error('Section editing protection is unavailable in this version.');
			}
			if (location === 'right-split') this.splitGroups.set(container, leaf.parent);
			const tab = { container, group: leaf.parent, leaf, view, file, editor: target, outline, foldIsolation, releaseEdits };
			this.tabs.set(leaf, tab);
			revealSection(target, section);
			this.labelTabs();
			workspace.setActiveLeaf(leaf, { focus: true });
		} catch (error) {
			const tab = this.tabs.get(leaf);
			if (tab) this.release(tab);
			leaf.detach();
			throw error;
		}
	}

	private labelTabs(): void {
		const entries = [...this.tabs.values()].flatMap(tab => {
			const section = tab.editor.state.field(zoomSection, false);
			return section ? [{ tab, section, name: sectionDisplayLabel(section.label) }] : [];
		});
		for (const { tab, section, name } of entries) {
			const title = (tab.leaf as WorkspaceLeaf & { tabHeaderInnerTitleEl?: HTMLElement }).tabHeaderInnerTitleEl;
			if (!title) continue;
			const duplicated = entries.some(other => other.tab !== tab && other.tab.container === tab.container
				&& other.tab.file.basename === tab.file.basename && other.name === name);
			const source = duplicated ? `${tab.file.basename} (line ${section.line})` : tab.file.basename;
			const tooltip = `${name}\n${tab.file.path} · line ${section.line}`;
			if (!tab.header || tab.header.title !== title || tab.header.label.parentElement !== title
				|| tab.header.tooltip !== tooltip) {
				const nativeTitle = tab.header?.title === title ? tab.header.nativeTitle : title.getAttribute('title');
				const label = title.createSpan({ cls: 'zoom-into-section-peng-tab-label' });
				setTooltip(label, tooltip, zoomTooltipOptions);
				title.replaceChildren(label);
				tab.header = { title, label, nativeTitle, tooltip };
			}
			title.removeAttribute('title');
			const text = `${name} · ${source}`;
			if (tab.header.label.textContent !== text) tab.header.label.textContent = text;
		}
	}

	private release(tab: ZoomTab): void {
		this.tabs.delete(tab.leaf);
		try {
			if (tab.editor.state.field(zoomSection, false)) tab.editor.dispatch({ effects: setZoomSection.of(null) });
		} finally {
			try {
				tab.foldIsolation.release();
			} finally {
				tab.releaseEdits();
				const header = tab.header;
				if (header && header.label.parentElement === header.title) {
					header.label.replaceWith(tab.view.getDisplayText());
					if (header.nativeTitle !== null) header.title.setAttribute('title', header.nativeTitle);
				}
				this.labelTabs();
			}
		}
	}
}
