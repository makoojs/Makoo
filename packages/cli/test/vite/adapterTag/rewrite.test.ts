import { parseSync } from 'vite';
import { describe, expect, it } from 'vitest';
import type { ModuleTag } from '../../../src/vite/adapterTag/frameworks';
import { ownExports, writeTag } from '../../../src/vite/adapterTag/rewrite';

const file = 'src/Panel.tsx';
const resolvedTag: ModuleTag = {
	status: 'resolved',
	framework: 'react',
	adapter: { package: '@makoojs/react', name: 'reactAdapter' }
};
const unsupportedTag: ModuleTag = { status: 'unsupported', framework: 'solid' };

function parseOwnExports(code: string) {
	return ownExports(code, parseSync(file, code).program);
}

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

describe('ownExports', () => {
	it('collects every identifier from a const declaration', () => {
		const code = 'export const A = 1, B = 2;';

		expect(parseOwnExports(code).exports).toEqual([
			{ local: 'A', exported: 'A' },
			{ local: 'B', exported: 'B' }
		]);
	});

	it.each([
		'export let L = 1;',
		'export var V = 2;'
	])('leaves mutable declaration untagged: %s', (code) => {
		expect(parseOwnExports(code).exports).toEqual([]);
	});

	it('leaves a destructuring const declaration untouched', () => {
		expect(parseOwnExports('export const { d1, d2 } = obj;').exports).toEqual([]);
	});

	it('collects a named function declaration', () => {
		expect(parseOwnExports('export function F() {}').exports).toEqual([
			{ local: 'F', exported: 'F' }
		]);
	});

	it('collects a named class declaration', () => {
		expect(parseOwnExports('export class K {}').exports).toEqual([
			{ local: 'K', exported: 'K' }
		]);
	});

	it.each([
		['export default function Named() {}', { local: 'Named', exported: 'default' }],
		['export default class NamedClass {}', { local: 'NamedClass', exported: 'default' }]
	] as const)('collects a named default declaration: %s', (code, ownExport) => {
		expect(parseOwnExports(code).exports).toEqual([ownExport]);
	});

	it('rewrites an anonymous default expression to a local binding', () => {
		expect(parseOwnExports('export default () => null;').exports).toEqual([
			{ local: '__makoo_default', exported: 'default' }
		]);
	});

	it('collects an anonymous default function declaration', () => {
		expect(parseOwnExports('export default function () { return null; }').exports).toEqual([
			{ local: '__makoo_default', exported: 'default' }
		]);
	});

	it('collects an anonymous default class declaration', () => {
		expect(parseOwnExports('export default class {}').exports).toEqual([
			{ local: '__makoo_default', exported: 'default' }
		]);
	});

	it('does not tag re-exports', () => {
		const code = "export { Q } from './other'; export * from './all';";

		expect(parseOwnExports(code).exports).toEqual([]);
	});

	it('does not tag an imported local', () => {
		const code = "import { I as Imported } from './other'; export { Imported };";

		expect(parseOwnExports(code).exports).toEqual([]);
	});

	it('does not tag locals bound by top-level let or var', () => {
		const code =
			'let L = 1; var V = 2; export let ExportedL = 3; export { ExportedL as PublicL }; export var ExportedV = 4; export { ExportedV as PublicV };';

		expect(parseOwnExports(code).exports).toEqual([]);
	});

	it('supports a string-literal exported name', () => {
		const code = 'const x = 1; export { x as "string-name" };';

		expect(parseOwnExports(code).exports).toEqual([{ local: 'x', exported: 'string-name' }]);
	});
});

describe('rewritten module', () => {
	it.each([
		'export const A = 1, B = 2;',
		'export function F() {}',
		'export class K {}',
		'export default function Named() {}',
		'export default class NamedClass {}',
		'export default () => null;',
		'export default function () { return null; }',
		'export default class {}',
		'import I from \'./other\'; let L = 0; const Local = 1; export { I, Local as "string-name", L };',
		'const x = 1; export { x as "café" };'
	])('preserves valid syntax and exported names for %s', (code) => {
		const input = parseSync(file, code);
		const output = writeTag(code, parseOwnExports(code), file, unsupportedTag);
		const parsedOutput = parseSync(file, output.code);

		expect(parsedOutput.errors).toEqual([]);
		expect([...new Set(exportedNames(parsedOutput.program))].sort()).toEqual(
			[...new Set(exportedNames(input.program))].sort()
		);
	});
});

describe('writeTag', () => {
	it('writes a pure per-export call and imports the adapter only for a resolved tag', () => {
		const code = 'export const Panel = () => null;';
		const own = parseOwnExports(code);
		const output = writeTag(code, own, file, resolvedTag);

		expect(output.code).toContain(
			"import { tagComponent as __makoo_tag } from 'virtual:makoo/adapter-tag';"
		);
		expect(output.code).toContain(
			'import { reactAdapter as __makoo_adapter } from "@makoojs/react";'
		);
		expect(output.code).toContain(
			'const __makoo_tag_value = {"status":"resolved","framework":"react","file":"src/Panel.tsx","adapter":__makoo_adapter};'
		);
		expect(output.code).toContain(
			'const __makoo_export_0 = /*#__PURE__*/ __makoo_tag(Panel, __makoo_tag_value);'
		);
		expect(output.code).toContain('export { __makoo_export_0 as Panel };');
	});

	it('omits the adapter import and property for a non-resolved tag', () => {
		const code = 'export const Panel = () => null;';
		const output = writeTag(code, parseOwnExports(code), file, unsupportedTag);

		expect(output.code).not.toContain('__makoo_adapter');
		expect(output.code).toContain(
			'const __makoo_tag_value = {"status":"unsupported","framework":"solid","file":"src/Panel.tsx"};'
		);
	});

	it('exports an anonymous default through the default export name only', () => {
		const code = 'export default () => null;';
		const output = writeTag(code, parseOwnExports(code), file, unsupportedTag);

		expect(output.code).toContain('export { __makoo_export_0 as default };');
		expect(output.code).not.toContain('__makoo_export_0 as __makoo_default');
	});

	it.each([
		['string-literal', 'const x = 1; export { x as "string-name" };', '"string-name"'],
		['non-ASCII', 'const x = 1; export { x as "café" };', '"café"']
	] as const)('quotes a %s exported name', (_label, code, exportedName) => {
		const output = writeTag(code, parseOwnExports(code), file, unsupportedTag);

		expect(output.code).toContain(`export { __makoo_export_0 as ${exportedName} };`);
	});
});
