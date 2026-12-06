import { foldable, foldEffect, foldedRanges, forceParsing, syntaxTreeAvailable, unfoldEffect } from '@codemirror/language';
import { EditorSelection, Transaction } from '@codemirror/state';
import type { StateEffect, TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { sameLevelFoldGroup } from './sections';

interface FoldRange {
	from: number;
	to: number;
}

interface FoldTarget {
	range: FoldRange;
	eligible: boolean;
	folded: boolean;
}

export function planFoldEffects(targets: readonly FoldTarget[]): StateEffect<FoldRange>[] {
	const eligible = targets.filter(target => target.eligible);
	if (!eligible.length) return [];

	const collapse = eligible.some(target => !target.folded);
	const effects: StateEffect<FoldRange>[] = [];
	for (const { range, eligible, folded } of targets) {
		if (collapse && eligible && !folded) effects.push(foldEffect.of(range));
		if (folded && (!collapse || !eligible)) effects.push(unfoldEffect.of(range));
	}
	return effects;
}

export function toggleSameLevelFolds(view: EditorView, group: ReturnType<typeof sameLevelFoldGroup>): void {
	const readTargets = () => {
		const state = view.state;
		const targets: FoldTarget[] = [];
		for (const item of group) {
			const eligible = item.kind !== 'heading' || item.hasContent;
			const line = state.doc.line(item.kind === 'heading' ? item.lastLine : item.line);
			if (item.kind === 'bullet' && item.to <= line.to) continue;
			const range = foldable(state, line.from, line.to);
			const existing: FoldRange[] = [];
			foldedRanges(state).between(line.from, line.to, (from, to) => {
				if (from >= line.from && from <= line.to) existing.push({ from, to });
			});
			const folded = existing.some(fold => fold.from === range?.from && fold.to === range.to);
			if (existing.length > Number(folded)) return;
			if (range) targets.push({ range, eligible, folded });
			else if (eligible && !syntaxTreeAvailable(state)) return;
		}
		return targets;
	};

	let targets = readTargets();
	if (!targets && !syntaxTreeAvailable(view.state) && forceParsing(view, view.state.doc.length, 50)) targets = readTargets();
	if (!targets) return;
	const effects = planFoldEffects(targets);
	if (!effects.length) return;

	const state = view.state;
	const head = state.selection.main.head;
	const hidingCursor = effects.find(effect => effect.is(foldEffect) && effect.value.from < head && head < effect.value.to);
	const transaction: TransactionSpec = { effects, annotations: Transaction.addToHistory.of(false) };
	if (hidingCursor) {
		const ranges = [...state.selection.ranges];
		ranges[state.selection.mainIndex] = EditorSelection.cursor(state.doc.lineAt(hidingCursor.value.from).to);
		transaction.selection = EditorSelection.create(ranges, state.selection.mainIndex);
		transaction.scrollIntoView = true;
	}
	view.dispatch(transaction);
}
