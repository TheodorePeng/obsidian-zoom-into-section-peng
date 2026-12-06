import { EditorView, ViewPlugin } from '@codemirror/view';
import { Component, MarkdownView, Plugin } from 'obsidian';
import type { WorkspaceContainer } from 'obsidian';
import { canvasSource } from './canvas-source';
import { codeMirror } from './fold-isolation';
import { sameLevelFoldGroup } from './sections';
import { readSettings, ZoomSettingTab } from './settings';
import type { OpeningLocation } from './settings';
import { toggleSameLevelFolds } from './smart-folding';
import { zoomBreadcrumbs, zoomEditor, zoomSection } from './zoom-editor';
import { ZoomTabs } from './zoom-tabs';

export default class ZoomIntoSection extends Plugin {
	settings = readSettings(null);

	async onload(): Promise<void> {
		this.settings = readSettings(await this.loadData());
		this.addSettingTab(new ZoomSettingTab(this));

		const tabs = new ZoomTabs(this.app);
		const iframeClicks = new AbortController();
		this.register(() => iframeClicks.abort());
		this.registerEditorExtension([
			zoomEditor,
			ViewPlugin.define(editor => {
				const click = (event: MouseEvent) => tabs.handleClick(event, this.settings.openingLocation, editor);
				let listening: Document | undefined;
				const sync = () => {
					// Canvas can create the editor before mounting it in the iframe.
					const owner = editor.dom.ownerDocument;
					const doc = owner.defaultView?.frameElement ? owner : undefined;
					if (listening === doc) return;
					listening?.removeEventListener('click', click, true);
					listening = doc;
					doc?.addEventListener('click', click, { capture: true, signal: iframeClicks.signal });
				};
				sync();
				editor.dom.addEventListener('focusin', sync, { signal: iframeClicks.signal });
				return {
					update: sync,
					destroy: () => {
						listening?.removeEventListener('click', click, true);
						editor.dom.removeEventListener('focusin', sync);
					},
				};
			}),
			zoomBreadcrumbs(
				editor => tabs.noteName(editor),
				(editor, section) => tabs.navigate(editor, section),
			),
			EditorView.updateListener.of(update => {
				const before = update.startState.field(zoomSection, false);
				const after = update.state.field(zoomSection, false);
				if (before !== after || (before && update.docChanged)) tabs.update(update, !!before && !after);
			}),
		]);
		this.register(() => tabs.dispose());
		const addOpenCommand = (id: string, name: string, location?: OpeningLocation) => {
			this.addCommand({
				id,
				name,
				checkCallback: checking => tabs.command(checking, location ?? this.settings.openingLocation),
			});
		};
		addOpenCommand('open-section-in-zoom-tab', 'Open section in zoom tab');
		addOpenCommand('open-section-in-current-tab-group', 'Open section in current tab group', 'same-group');
		addOpenCommand('open-section-in-right-split', 'Open section in right split', 'right-split');
		for (const [scope, name] of [
			['branch', 'Toggle same-level folds in branch'],
			['note', 'Toggle same-level folds in note'],
		] as const) {
			this.addCommand({
				id: `toggle-same-level-folds-in-${scope}`,
				name,
				editorCheckCallback: (checking, editor, context) => {
					if (!(context instanceof MarkdownView) || context.editor !== editor || context.getMode() !== 'source') return false;
					const view = codeMirror(editor);
					if (!view || view.state.field(zoomSection, false)) return false;
					const group = sameLevelFoldGroup(view.state.doc, view.state.selection.main.head, scope);
					if (!group.length) return false;
					if (!checking) toggleSameLevelFolds(view, group);
					return true;
				},
			});
		}
		const workspace = this.app.workspace;
		this.registerEvent(workspace.on('layout-change', () => tabs.checkLayout()));
		this.registerEvent(workspace.on('file-open', () => tabs.checkLayout()));
		this.registerEvent(this.app.vault.on('rename', file => tabs.refreshFile(file)));

		const listeners = new Map<WorkspaceContainer, Component>();
		let unloaded = false;
		const registerWindow = (container: WorkspaceContainer) => {
			if (unloaded || listeners.has(container)) return;
			const component = this.addChild(new Component());
			listeners.set(container, component);
			component.registerDomEvent(container.doc, 'click', event => {
				tabs.handleClick(event, this.settings.openingLocation);
			}, { capture: true });
		};
		this.register(() => {
			unloaded = true;
			listeners.clear();
		});
		this.registerEvent(workspace.on('window-open', registerWindow));
		this.registerEvent(workspace.on('window-close', container => {
			const component = listeners.get(container);
			if (component) this.removeChild(component);
			listeners.delete(container);
			tabs.closeWindow(container);
		}));
		workspace.onLayoutReady(() => {
			if (unloaded) return;
			registerWindow(workspace.rootSplit);
			workspace.iterateAllLeaves(leaf => {
				registerWindow(leaf.getContainer());
				// The workspace refreshes Markdown tabs when extensions change, but leaves open Canvas editors alone.
				canvasSource(leaf)?.refreshOptions();
			});
		});
	}
}
