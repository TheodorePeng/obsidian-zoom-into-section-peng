import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foldEffect, unfoldEffect } from '@codemirror/language';
import { Text } from '@codemirror/state';
import { sameLevelFoldGroup } from '../src/sections.ts';
import { planFoldEffects } from '../src/smart-folding.ts';

const markdown = (...lines: string[]) => Text.of(lines);

test('headings group by Markdown level and optionally by parent', () => {
	const doc = markdown('# A', '### Jump', '%% ignored %%', '### Same', 'Body',
		'## Middle', '### Inner', '![[picture.png]]', '# B', '### Other', 'Body');
	const group = (line: number, scope: 'branch' | 'note') => sameLevelFoldGroup(doc, doc.line(line).from, scope);
	assert.deepEqual(group(2, 'branch').map(item => item.line), [2, 4]);
	assert.deepEqual(group(2, 'note').map(item => item.line), [2, 4, 7, 10]);
	assert.deepEqual(group(2, 'note').map(item => item.kind === 'heading' && item.hasContent), [false, true, true, true]);
	assert.equal(group(6, 'branch')[0]?.kind === 'heading' && group(6, 'branch')[0].hasContent, true);
	assert.deepEqual(group(5, 'branch'), []);
});

test('lists group by direct heading or parent and select the innermost item on a continuation', () => {
	const doc = markdown('## A', '- A', '  - A1', '    continuation', '  - A2', '- B', '  - B1',
		'', 'Separate paragraph.', '', '- C', '### Child', '- D', '  - D1', '', '1. Ordered', '   - E1');
	const group = (line: number, scope: 'branch' | 'note') =>
		sameLevelFoldGroup(doc, doc.line(line).from, scope).map(item => item.line);
	assert.deepEqual(group(3, 'branch'), [3, 5]);
	assert.deepEqual(group(4, 'note'), [3, 5, 7, 14, 17]);
	assert.deepEqual(group(2, 'branch'), [2, 6, 11]);
	assert.deepEqual(group(13, 'branch'), [13]);
	assert.deepEqual(group(2, 'note'), [2, 6, 11, 13]);
	assert.deepEqual(group(9, 'note'), []);
	assert.deepEqual(group(16, 'note'), []);
});

test('frontmatter, comment markers and fenced Markdown supply no fake peers', () => {
	const doc = markdown('---', '- Fake YAML', '---', '# Real', '%%', '## Fake', '%%',
		'```md', '# Fake code', '- Fake bullet', '```', '## End');
	const group = (line: number) => sameLevelFoldGroup(doc, doc.line(line).from, 'note');
	for (const line of [2, 6, 9, 10]) assert.deepEqual(group(line), []);
	assert.deepEqual(group(4).map(item => item.kind === 'heading' && item.hasContent), [true]);
	assert.deepEqual(group(12).map(item => item.kind === 'heading' && item.hasContent), [false]);
});

test('mixed states fold first, clear empty headings, and unfold an entirely folded group', () => {
	const open = { range: { from: 5, to: 10 }, eligible: true, folded: false };
	const closed = { range: { from: 15, to: 20 }, eligible: true, folded: true };
	const empty = { range: { from: 25, to: 30 }, eligible: false, folded: true };
	const mixed = planFoldEffects([open, closed, empty]);
	assert.deepEqual(mixed.map(effect => [effect.is(foldEffect), effect.value]), [[true, open.range], [false, empty.range]]);
	const unfolded = planFoldEffects([closed, empty]);
	assert.ok(unfolded.every(effect => effect.is(unfoldEffect)));
	assert.deepEqual(unfolded.map(effect => effect.value), [closed.range, empty.range]);
	assert.deepEqual(planFoldEffects([empty]), []);
});
