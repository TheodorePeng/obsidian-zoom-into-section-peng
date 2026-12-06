import { parser } from '@lezer/markdown';
import type { SyntaxNode } from '@lezer/common';
import type { ChangeDesc, Text } from '@codemirror/state';

export interface Section {
	from: number;
	to: number;
	line: number;
	kind: 'heading' | 'bullet';
	label: string;
}

const headings = /^ATXHeading([1-6])$/;
const sectionsByDocument = new WeakMap<Text, Section[]>();

interface FoldHeading {
	kind: 'heading';
	line: number;
	lastLine: number;
	level: number;
	parent: FoldHeading | undefined;
	hasContent: boolean;
}

interface FoldListItem {
	kind: 'bullet' | 'ordered';
	line: number;
	to: number;
	depth: number;
	parent: FoldListItem | undefined;
	heading: FoldHeading | undefined;
}

const foldStructureByDocument = new WeakMap<Text, {
	headings: FoldHeading[];
	items: FoldListItem[];
	text: string;
}>();

export function sectionDisplayLabel(label: string): string {
	if (!label) return 'Section';
	if (!label.includes('](')) return label;

	let from = 0;
	let result = '';
	parser.parse(label).iterate({
		enter({ node }) {
			if (node.name !== 'Link') return undefined;
			const [open, close, destination] = node.getChildren('LinkMark');
			if (!open || !close || !destination || label[destination.from] !== '(') return undefined;
			result += label.slice(from, node.from) + label.slice(open.to, close.from);
			from = node.to;
			return false;
		},
	});
	return result + label.slice(from);
}

function headingLevel(node: SyntaxNode): number {
	return Number(headings.exec(node.name)?.[1]) || 0;
}

function contentEnd(node: SyntaxNode, text: string): number {
	let end = node.to;
	while (end > node.from && text[end - 1] === '\n') end--;
	return end;
}

function frontmatterEnd(doc: Text): number {
	if (doc.line(1).text.trim() !== '---') return 0;
	for (let number = 2; number <= doc.lines; number++) {
		const line = doc.line(number);
		if (/^(?:---|\.\.\.)\s*$/.test(line.text)) return line.to;
	}
	return 0;
}

function withoutComments(text: string, firstContent: number): string {
	if (!text.includes('%%')) return text;

	const codeSpans: { from: number; to: number }[] = [];
	parser.parse(text).iterate({
		enter(node) {
			if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'InlineCode') {
				codeSpans.push({ from: node.from, to: node.to });
				return false;
			}
			return undefined;
		},
	});

	const parts: string[] = [];
	let from = 0;
	let opening = -1;
	let codeIndex = 0;
	for (const match of text.matchAll(/%%/g)) {
		const index = match.index;
		if (index < firstContent) continue;
		let preceding = index - 1;
		while (preceding >= 0 && text[preceding] === '\\') preceding--;
		if ((index - preceding - 1) % 2 !== 0) continue;

		if (opening !== -1) {
			const end = index + 2;
			parts.push(text.slice(from, opening), text.slice(opening, end).replace(/[^\n]/g, ' '));
			from = end;
			opening = -1;
			continue;
		}

		while (codeSpans[codeIndex] && codeSpans[codeIndex]!.to <= index) codeIndex++;
		const code = codeSpans[codeIndex];
		if (!code || index < code.from) opening = index;
	}
	parts.push(text.slice(from));
	return parts.join('');
}

function parseDocument(doc: Text) {
	const text = doc.toString();
	const firstContent = frontmatterEnd(doc);
	const parsedText = withoutComments(text, firstContent);
	return { text, firstContent, parsedText, tree: parser.parse(parsedText) };
}

function readFoldStructure(doc: Text) {
	const cached = foldStructureByDocument.get(doc);
	if (cached) return cached;

	const { firstContent, parsedText, tree } = parseDocument(doc);
	const structure = { headings: [] as FoldHeading[], items: [] as FoldListItem[], text: parsedText };
	const headingStack: FoldHeading[] = [];
	for (let block = tree.topNode.firstChild; block; block = block.nextSibling) {
		if (block.from < firstContent) continue;
		const level = headingLevel(block) || Number(/^SetextHeading([12])$/.exec(block.name)?.[1]) || 0;
		if (level) {
			while (headingStack.length && headingStack[headingStack.length - 1]!.level >= level) headingStack.pop();
			const heading: FoldHeading = {
				kind: 'heading',
				line: doc.lineAt(block.from).number,
				lastLine: doc.lineAt(contentEnd(block, parsedText)).number,
				level,
				parent: headingStack[headingStack.length - 1],
				hasContent: false,
			};
			headingStack.push(heading);
			structure.headings.push(heading);
			continue;
		}

		for (const heading of headingStack) heading.hasContent = true;
		const heading = headingStack[headingStack.length - 1];
		const listStack: FoldListItem[] = [];
		block.cursor().iterate(node => {
			if (node.name !== 'ListItem') return;
			const parent = listStack[listStack.length - 1];
			const item: FoldListItem = {
				kind: node.node.parent?.name === 'BulletList' ? 'bullet' : 'ordered',
				line: doc.lineAt(node.from).number,
				to: contentEnd(node.node, parsedText),
				depth: (parent?.depth ?? 0) + 1,
				parent,
				heading,
			};
			listStack.push(item);
			if (parent?.line !== item.line) structure.items.push(item);
		}, node => {
			if (node.name === 'ListItem') listStack.pop();
		});
	}
	foldStructureByDocument.set(doc, structure);
	return structure;
}

export function sameLevelFoldGroup(doc: Text, position: number, scope: 'branch' | 'note') {
	const structure = readFoldStructure(doc);
	const line = doc.lineAt(position);
	const heading = structure.headings.find(item => item.line <= line.number && item.lastLine >= line.number);
	if (heading) {
		return structure.headings.filter(item => item.level === heading.level
			&& (scope === 'note' || item.parent === heading.parent));
	}
	if (!structure.text.slice(line.from, line.to).trim()) return [];
	for (let index = structure.items.length - 1; index >= 0; index--) {
		const item = structure.items[index]!;
		if (item.line > line.number || (item.line !== line.number && item.to <= line.from)) continue;
		if (item.kind !== 'bullet') return [];
		return structure.items.filter(candidate => candidate.kind === 'bullet' && candidate.depth === item.depth
			&& (scope === 'note' || (item.parent ? candidate.parent === item.parent : candidate.heading === item.heading)));
	}
	return [];
}

function readSections(doc: Text): Section[] {
	const cached = sectionsByDocument.get(doc);
	if (cached) return cached;

	const sections: Section[] = [];
	const { text, firstContent, parsedText, tree } = parseDocument(doc);
	tree.iterate({
		enter({ node }) {
			if (node.name !== 'Document' && node.to <= firstContent) return false;
			const level = headingLevel(node);
			const isHeading = level > 0 && node.parent?.name === 'Document';
			const isBullet = node.name === 'ListItem' && node.parent?.name === 'BulletList';
			if (!isHeading && !isBullet) return undefined;

			const line = doc.lineAt(node.from);
			// Compact nested list markers share a physical line and editing boundary.
			if (sections[sections.length - 1]?.line === line.number) return undefined;
			let to = contentEnd(node, text);
			if (isHeading) {
				let sibling = node.nextSibling;
				while (sibling && !(headingLevel(sibling) && headingLevel(sibling) <= level)) {
					to = contentEnd(sibling, text);
					sibling = sibling.nextSibling;
				}
			}
			const markEnd = node.firstChild?.to ?? node.from;
			const label = parsedText.slice(markEnd, line.to).trim()
				.replace(/^\[[ xX]\]\s+/, '').replace(/\s+#+\s*$/, '');
			sections.push({ from: line.from, to, line: line.number, kind: isHeading ? 'heading' : 'bullet', label });
			return undefined;
		},
	});
	sectionsByDocument.set(doc, sections);
	return sections;
}

export function findSection(doc: Text, position: number, exactLine = false): Section | undefined {
	const line = doc.lineAt(position).number;
	const sections = readSections(doc);
	for (let index = sections.length - 1; index >= 0; index--) {
		const section = sections[index]!;
		if (section.line === line || (!exactLine && position >= section.from && position <= section.to)) return section;
	}
	return undefined;
}

export function sameSection(a: Section, b: Section): boolean {
	return a.from === b.from && a.kind === b.kind;
}

export function isSectionDescendant(section: Section, parent: Section): boolean {
	return section.from > parent.from && section.to <= parent.to;
}

export function sectionAncestors(doc: Text, section: Section): Section[] {
	return readSections(doc).filter(candidate => isSectionDescendant(section, candidate));
}

export function mapSection(section: Section, changes: ChangeDesc, before: Text, after: Text): Section | undefined {
	const root = before.line(section.line);
	let deletedRoot = false;
	changes.iterChangedRanges((from, to) => {
		// Removing a whole root line can place a sibling at the same offset.
		if (from <= root.from && to > root.to) deletedRoot = true;
	});
	if (deletedRoot) return;

	// Insertions before the root move the original node to a later line.
	const moved = changes.mapPos(section.from, 1);
	const resolved = findSection(after, moved, true);
	return resolved?.kind === section.kind ? resolved : undefined;
}

export function changesWithin(section: Section, changes: ChangeDesc): boolean {
	let within = true;
	changes.iterChangedRanges((from, to) => {
		if (from < section.from || to > section.to) within = false;
	});
	return within;
}

/** Renderer block lines and list item offsets are zero-based. */
export function findRenderedSection(
	doc: Text, kind: Section['kind'], start: number, end: number, relative?: string,
): Section | undefined {
	if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(end) || end < start) return;
	if (kind === 'bullet' && (relative === undefined || !/^\d+$/.test(relative))) return;
	const line = start + (kind === 'bullet' ? Number(relative) : 0);
	if (!Number.isSafeInteger(line) || line > end || line >= doc.lines) return;
	const section = findSection(doc, doc.line(line + 1).from, true);
	return section?.kind === kind ? section : undefined;
}
