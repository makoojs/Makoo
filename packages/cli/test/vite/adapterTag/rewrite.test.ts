import { parseSync } from 'vite';
import { describe, expect, it } from 'vitest';
import type { ModuleTag } from '../../../src/vite/adapterTag/frameworks';
import { tagEdits, writeTag } from '../../../src/vite/adapterTag/rewrite';

const file = 'src/Panel.tsx';
const resolvedTag: ModuleTag = {
	status: 'resolved',
	framework: 'react',
	adapter: { package: '@makoojs/react', name: 'reactAdapter' }
};
const unresolvedTag: ModuleTag = { status: 'ambiguous', frameworks: ['react', 'vue'] };

function exportedNames(program: ReturnType<typeof parseSync>['program']): string[] {
	return program.body.flatMap((node) => {
		if (node.type === 'ExportDefaultDeclaration') return ['default'];
		if (node.type !== 'ExportNamedDeclaration') return [];
		if (node.declaration) {
			if (node.declaration.type === 'VariableDeclaration') {
				return node.declaration.declarations.flatMap(({ id }) =>
					id.type === 'Identifier' ? [id.name] : []
				);
			}
			if (
				node.declaration.type === 'FunctionDeclaration' ||
				node.declaration.type === 'ClassDeclaration'
			) {
				return node.declaration.id ? [node.declaration.id.name] : [];
			}
			return [];
		}
		return node.specifiers.map(({ exported }) =>
			exported.type === 'Identifier' ? exported.name : exported.value
		);
	});
}

function importSources(code: string): string[] {
	return parseSource(code).program.body.flatMap((node) =>
		node.type === 'ImportDeclaration' ? [node.source.value] : []
	);
}

function parseSource(code: string) {
	return parseSync(file, code, { preserveParens: false });
}

describe('tagEdits', () => {
	it.each([
		'export const A = 1, B = 2;',
		'export let L = {};',
		'export function F() {}',
		'export async function G() {}',
		'export class K {}',
		'export default function Named() {}',
		'export default class NamedClass {}',
		'export default () => null;',
		'export default function () { return null; }',
		'export default class {}',
		'export default (function () { return null; });',
		'const P = {}; export default P;',
		'import I from \'./other\'; let L = 0; const Local = {}; export { I, Local as "string-name", L };',
		'let { a } = obj; export { a };'
	])('keeps valid syntax and the exported names for %s', (code) => {
		const input = parseSource(code);
		const output = writeTag(code, tagEdits(input.program), file, unresolvedTag);
		const parsedOutput = parseSource(output.code);

		expect(parsedOutput.errors).toEqual([]);
		expect([...new Set(exportedNames(parsedOutput.program))].sort()).toEqual(
			[...new Set(exportedNames(input.program))].sort()
		);
	});

	it.each([
		["export { Q } from './other'; export * from './all';", 're-exports'],
		["import { I as Imported } from './other'; export { Imported };", 'imported locals'],
		['export const { d1, d2 } = obj;', 'destructured declarations'],
		['const { Panel } = obj; export { Panel };', 'destructured bindings in export lists'],
		['let x; export { x };', 'uninitialized bindings'],
		['const local = 1;', 'modules without exports']
	])('returns no edits for %s', (code) => {
		expect(tagEdits(parseSource(code).program)).toEqual([]);
	});
});

describe('writeTag', () => {
	it.each([
		'[1, 2].forEach(register)',
		'(function () {})()',
		'`label`'
	])('keeps %s a separate statement after a function declaration without semicolons', (next) => {
		const code = `setup()\nexport function Panel() { return null }\n${next}\n`;
		const output = writeTag(code, tagEdits(parseSource(code).program), file, unresolvedTag);
		const last = parseSource(output.code).program.body.at(-1);

		expect(output.code.slice(last?.start, last?.end)).toBe(next);
	});

	it('imports the adapter only for a resolved tag', () => {
		const code = 'export const Panel = () => null;';
		const edits = tagEdits(parseSource(code).program);

		expect(importSources(writeTag(code, edits, file, resolvedTag).code)).toContain(
			'@makoojs/react'
		);
		expect(importSources(writeTag(code, edits, file, unresolvedTag).code)).not.toContain(
			'@makoojs/react'
		);
	});
});
