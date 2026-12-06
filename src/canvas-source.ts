import { TFile } from 'obsidian';
import type { Editor, ItemView, WorkspaceLeaf } from 'obsidian';
import { codeMirror } from './fold-isolation';
import { previewSection } from './preview-source';
import type { PreviewMode } from './preview-source';

// Canvas file cards host their editors in iframes. Keep the private Canvas
// shape here so missing internals only affect file card Zoom.
interface CanvasNode {
	isEditing?: boolean;
	nodeEl?: HTMLElement;
	file?: TFile;
	child?: { file?: TFile; editor?: Editor; editMode?: { updateOptions?: () => void }; previewMode?: PreviewMode };
	getData?: () => { type?: string; subpath?: string };
}

interface CanvasView extends ItemView {
	canvas?: {
		nodes?: Map<string, CanvasNode>;
		selection?: Set<CanvasNode>;
	};
}

export function canvasSource(leaf: WorkspaceLeaf) {
	const view = leaf.view as CanvasView;
	if (view.getViewType() !== 'canvas') return;
	const canvas = view.canvas;
	if (!canvas) return;
	const { nodes, selection } = canvas;
	if (!(nodes instanceof Map) || !(selection instanceof Set)) return;

	const editing = [...nodes].filter(([, node]) => node.isEditing);
	const entry = editing[0];
	if (editing.length !== 1 || !entry || selection.size !== 1) return;
	const [id, card] = entry;
	if (!selection.has(card)) return;

	const file = card.file;
	const editor = card.child?.editor && codeMirror(card.child.editor);
	const data = card.getData?.();
	if (data?.type !== 'file' || data.subpath || !(file instanceof TFile) || file.extension !== 'md'
		|| file !== card.child?.file || !editor || !card.nodeEl) return;

	const editorBelongsToCard = () => {
		const root = editor.dom;
		const frame = root.ownerDocument.defaultView?.frameElement;
		return root.isConnected && !!card.nodeEl && (card.nodeEl.contains(root) || (!!frame && card.nodeEl.contains(frame)));
	};
	const cardIsCurrent = () => {
		const current = card.getData?.();
		return leaf.view === view && view.canvas === canvas && canvas.nodes === nodes && nodes.get(id) === card
			&& card.file === file && current?.type === 'file' && !current.subpath && !!card.nodeEl?.isConnected
			&& view.containerEl.contains(card.nodeEl);
	};
	if (!cardIsCurrent() || !editorBelongsToCard()) return;

	const doc = editor.state.doc;
	return {
		file,
		editor,
		doc,
		position: editor.state.selection.main.head,
		refreshOptions: () => card.child?.editMode?.updateOptions?.(),
		isCurrent: (afterOpen: boolean) => {
			if (!cardIsCurrent() || [...nodes.values()].some(node => node !== card && node.isEditing)) return false;
			if (selection.size && (selection.size !== 1 || !selection.has(card))) return false;
			const current = card.child?.editor && codeMirror(card.child.editor);
			// Opening the destination may end card editing and dispose its iframe.
			if (afterOpen && (!card.isEditing || !current)) return !current || current.state.doc.eq(doc);
			return card.isEditing === true && selection.has(card) && current === editor
				&& editorBelongsToCard() && editor.state.doc.eq(doc);
		},
	};
}

export function canvasPreviewSource(leaf: WorkspaceLeaf, target: Element) {
	const view = leaf.view as CanvasView;
	if (view.getViewType() !== 'canvas' || !view.containerEl.contains(target)) return;
	const canvas = view.canvas;
	const nodes = canvas?.nodes;
	if (!(nodes instanceof Map)) return;
	const nodeEl = target.closest<HTMLElement>('.canvas-node');
	if (!nodeEl) return;
	const entry = [...nodes].find(([, node]) => node.nodeEl === nodeEl);
	if (!entry) return;
	const [id, card] = entry;
	const file = card.file;
	const mode = card.child?.previewMode;
	if (!(file instanceof TFile) || file.extension !== 'md' || !mode) return;
	const current = () => {
		const data = card.getData?.();
		return leaf.view === view && view.canvas === canvas && canvas?.nodes === nodes && nodes.get(id) === card
			&& card.nodeEl === nodeEl && nodeEl.isConnected && view.containerEl.contains(nodeEl)
			&& card.file === file && card.child?.file === file && card.child.previewMode === mode
			&& ![...nodes.values()].some(node => node.isEditing) && data?.type === 'file' && !data.subpath;
	};
	if (!current()) return;
	const hit = previewSection(mode, nodeEl, target);
	if (!hit) return;
	return { ...hit, file, isCurrent: (afterOpen: boolean) => current() && hit.isCurrent(afterOpen) };
}
