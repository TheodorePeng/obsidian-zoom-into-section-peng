import { Text } from '@codemirror/state';
import { findRenderedSection } from './sections';
import type { Section } from './sections';

interface RenderedBlock {
	el?: HTMLElement;
	start?: { line?: number };
	end?: { line?: number };
}

// Obsidian's rendered Markdown supplies source positions per rendered block.
// Keep the private renderer shape local to this preview adapter.
export interface PreviewMode {
	renderer?: {
		sizerEl?: HTMLElement;
		sections?: RenderedBlock[];
		lastText?: string;
		text?: string;
	};
}

function isNestedPreview(preview: Element, target: Element): boolean {
	const nested = target.closest('.markdown-embed, .internal-embed, blockquote, .callout');
	return !!nested && preview.contains(nested);
}

export function previewClickTarget(target: Element, x: number, y: number): Element | undefined {
	const blocker = target.closest('.canvas-node-content-blocker');
	if (blocker) {
		const card = blocker.closest('.canvas-node');
		// An unselected Canvas card has a native selection overlay above its preview.
		const underlying = target.ownerDocument.elementsFromPoint(x, y)
			.find(element => card?.contains(element) && element.closest('.markdown-preview-view'));
		if (!underlying) return;
		target = underlying;
	}
	const preview = target.closest('.markdown-preview-view');
	if (!preview || target.closest('a, input, select, textarea, [role="checkbox"], .task-list-item-checkbox')) return;
	if (target.closest('h1, h2, h3, h4, h5, h6, .heading-collapse-indicator, .list-bullet')) return target;
	if (target.closest('button, [role="button"]') || isNestedPreview(preview, target)) return;

	// Some themes render the bullet in a non-interactive pseudo-element on a
	// zero-width span. Resolve only the small area around that rendered marker.
	const markers = Array.from(preview.querySelectorAll<HTMLElement>('ul > li[data-line] > .list-bullet'))
		.filter(marker => {
			if (marker.closest('.markdown-preview-view') !== preview || !marker.getClientRects().length) return false;
			const box = marker.getBoundingClientRect();
			const scale = marker.offsetHeight ? box.height / marker.offsetHeight : 1;
			const center = (box.top + box.bottom) / 2;
			const radius = 7 * scale;
			return box.height > 0 && Math.abs(x - box.left) <= radius && Math.abs(y - center) <= radius;
		});
	return markers.length === 1 ? markers[0] : undefined;
}

export function previewSection(mode: PreviewMode | undefined, owner: HTMLElement, target: Element) {
	const renderer = mode?.renderer;
	const preview = target.closest('.markdown-preview-view');
	if (!renderer?.sizerEl || !preview || !owner.contains(preview) || !preview.contains(renderer.sizerEl)
		|| !renderer.sizerEl.contains(target) || isNestedPreview(preview, target)
		|| !Array.isArray(renderer.sections)) return;
	const snapshot = renderer.lastText;
	if (typeof snapshot !== 'string' || renderer.text !== snapshot) return;
	const blocks = renderer.sections;
	const block = blocks.find(candidate => candidate.el?.contains(target));
	const start = block?.start?.line;
	const end = block?.end?.line;
	if (!block?.el || start === undefined || end === undefined) return;

	const item = target.closest('.list-bullet')?.closest('li');
	const heading = target.closest('h1, h2, h3, h4, h5, h6')
		?? (target.closest('.heading-collapse-indicator') ? block.el.querySelector(':scope > :is(h1, h2, h3, h4, h5, h6)') : null);
	const kind: Section['kind'] | undefined = item?.parentElement?.tagName === 'UL' ? 'bullet'
		: heading && block.el.contains(heading) ? 'heading' : undefined;
	if (!kind || (kind === 'bullet' && (!item || !block.el.contains(item)))) return;

	const doc = Text.of(snapshot.replace(/\r\n?/g, '\n').split('\n'));
	const section = findRenderedSection(doc, kind, start, end, item?.getAttribute('data-line') ?? undefined);
	if (!section) return;
	if (kind === 'heading' && !new RegExp(`^ {0,3}#{${heading!.tagName.slice(1)}}(?:[ \\t]|$)`).test(doc.line(section.line).text)) return;
	return {
		doc,
		section,
		isCurrent: (afterOpen: boolean) => mode?.renderer === renderer && renderer.text === snapshot
			&& renderer.lastText === snapshot
			&& (afterOpen || (renderer.sections?.includes(block) === true && block.el?.isConnected === true)),
	};
}
