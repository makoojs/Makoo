import MagicString from 'magic-string';
import type { ModuleTag } from './frameworks';
import type { Program } from './imports';

export const tagRuntimeId = 'virtual:makoo/adapter-tag';

export type OwnExport = { readonly local: string; readonly exported: string };

export type OwnExports = {
	readonly exports: readonly OwnExport[];
	readonly edits: readonly SourceEdit[];
};

export type SourceEdit = { readonly start: number; readonly end: number; readonly text: string };

type Bindings = {
	readonly imported: ReadonlySet<string>;
	readonly mutable: ReadonlySet<string>;
};

type ExportDefault = Extract<Statement, { type: 'ExportDefaultDeclaration' }>;
type ExportNamed = Extract<Statement, { type: 'ExportNamedDeclaration' }>;

type Statement = Program['body'][number];
type VariableDeclaration = Extract<Statement, { type: 'VariableDeclaration' }>;

/** Module AST → collected own exports and source edits. */
export function ownExports(code: string, program: Program): OwnExports {
	const bindings = collectBindings(program);
	const rewrites = program.body.flatMap((node) => rewriteExport(code, node, bindings) ?? []);
	return {
		exports: rewrites.flatMap(({ exports }) => exports),
		edits: rewrites.flatMap(({ edits }) => edits)
	};
}

/** Appends pure tag calls and re-exports, for example `Panel` → `__makoo_tag(Panel, tag)`. */
export function writeTag(
	code: string,
	own: OwnExports,
	file: string,
	tag: ModuleTag
): { code: string; map: ReturnType<MagicString['generateMap']> } {
	const output = new MagicString(code);
	for (const edit of own.edits) {
		if (edit.start === edit.end) {
			output.appendLeft(edit.start, edit.text);
		} else {
			output.overwrite(edit.start, edit.end, edit.text);
		}
	}
	const rebindings = own.exports
		.map(
			({ local }, index) =>
				`const __makoo_export_${index} = /*#__PURE__*/ __makoo_tag(${local}, __makoo_tag_value);`
		)
		.join('\n');
	const exports = own.exports
		.map(({ exported }, index) => `__makoo_export_${index} as ${exportedName(exported)}`)
		.join(', ');
	output.append(`\n${tagValue(tag, file).join('\n')}\n${rebindings}\nexport { ${exports} };\n`);
	return { code: output.toString(), map: output.generateMap({ hires: true }) };
}

/** `export ...` → the matching export handler's rewrite. */
function rewriteExport(code: string, node: Statement, bindings: Bindings): OwnExports | undefined {
	switch (node.type) {
		case 'ExportDefaultDeclaration':
			return rewriteDefault(node);
		case 'ExportNamedDeclaration':
			if (node.source) return undefined;
			if (!node.declaration) return rewriteSpecifiers(code, node, bindings);
			if (node.declaration.type === 'VariableDeclaration') {
				return rewriteVariables(node, node.declaration);
			}
			return rewriteDeclaration(node, node.declaration);
		default:
			return undefined;
	}
}

/** `export function F() {}` → `function F() {}`. */
function rewriteDeclaration(
	node: ExportNamed,
	declaration: NonNullable<ExportNamed['declaration']>
): OwnExports | undefined {
	if (declaration.type !== 'FunctionDeclaration' && declaration.type !== 'ClassDeclaration') {
		return undefined;
	}
	if (!declaration.id) return undefined;
	return {
		exports: [{ local: declaration.id.name, exported: declaration.id.name }],
		edits: [stripExport(node, declaration)]
	};
}

/** `export default function Named() {}` → `function Named() {}`; other defaults → `const __makoo_default = ...`. */
function rewriteDefault(node: ExportDefault): OwnExports {
	const declaration = node.declaration;
	const isDeclaration =
		declaration.type === 'FunctionDeclaration' || declaration.type === 'ClassDeclaration';
	if (isDeclaration && declaration.id) {
		return {
			exports: [{ local: declaration.id.name, exported: 'default' }],
			edits: [stripExport(node, declaration)]
		};
	}
	const edits: SourceEdit[] = [
		{ ...stripExport(node, declaration), text: 'const __makoo_default = ' }
	];
	if (isDeclaration) {
		edits.push({ start: node.end, end: node.end, text: ';' });
	}
	return {
		exports: [{ local: '__makoo_default', exported: 'default' }],
		edits
	};
}

/** `export { own, imported }` → rebind own names and keep imported names. */
function rewriteSpecifiers(
	code: string,
	node: ExportNamed,
	bindings: Bindings
): OwnExports | undefined {
	const ownSpecifiers = node.specifiers.filter(({ local }) => {
		const name = bindingName(local);
		return !bindings.imported.has(name) && !bindings.mutable.has(name);
	});
	if (ownSpecifiers.length === 0) return undefined;
	const kept = node.specifiers.filter((specifier) => !ownSpecifiers.includes(specifier));
	const keptText = kept.map((specifier) => code.slice(specifier.start, specifier.end)).join(', ');
	const text = kept.length ? `export { ${keptText} };` : '';
	return {
		exports: ownSpecifiers.map(({ local, exported }) => ({
			local: bindingName(local),
			exported: bindingName(exported)
		})),
		edits: [{ start: node.start, end: node.end, text }]
	};
}

/** `export const A = 1` → `const A = 1`. */
function rewriteVariables(
	node: ExportNamed,
	declaration: VariableDeclaration
): OwnExports | undefined {
	if (declaration.kind !== 'const') return undefined;
	const names = declaration.declarations.flatMap(({ id }) =>
		id.type === 'Identifier' ? [id.name] : []
	);
	if (names.length !== declaration.declarations.length) return undefined;
	return {
		exports: names.map((name) => ({ local: name, exported: name })),
		edits: [stripExport(node, declaration)]
	};
}

/** `ModuleTag` → runtime imports and `__makoo_tag_value`. */
function tagValue(tag: ModuleTag, file: string): string[] {
	const adapter = tag.status === 'resolved' ? tag.adapter : undefined;
	const data =
		tag.status === 'resolved'
			? { status: tag.status, framework: tag.framework, file }
			: { ...tag, file };
	const json = JSON.stringify(data);
	const literal = adapter ? `{${json.slice(1, -1)},"adapter":__makoo_adapter}` : json;
	const lines = [`import { tagComponent as __makoo_tag } from '${tagRuntimeId}';`];
	if (adapter) {
		lines.push(
			`import { ${adapter.name} as __makoo_adapter } from ${JSON.stringify(adapter.package)};`
		);
	}
	lines.push(`const __makoo_tag_value = ${literal};`);
	return lines;
}

/** Reads an identifier or string-literal name. */
function bindingName(
	node:
		| { readonly type: 'Identifier'; readonly name: string }
		| { readonly type: 'Literal' | 'StringLiteral'; readonly value: string }
): string {
	return node.type === 'Identifier' ? node.name : node.value;
}

/** Collects imported and mutable top-level locals. */
function collectBindings(program: Program): Bindings {
	const importedLocals = new Set<string>();
	const mutableLocals = new Set<string>();
	for (const node of program.body) {
		if (node.type === 'ImportDeclaration') {
			for (const { local } of node.specifiers) importedLocals.add(bindingName(local));
		}
		const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
		if (declaration?.type === 'VariableDeclaration' && declaration.kind !== 'const') {
			for (const { id } of declaration.declarations) {
				if (id.type === 'Identifier') mutableLocals.add(id.name);
			}
		}
	}
	return { imported: importedLocals, mutable: mutableLocals };
}

/** Formats an exported name as an identifier or string. */
function exportedName(name: string): string {
	return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

/** Removes the `export` or `export default` prefix in front of a declaration. */
function stripExport(
	node: ExportDefault | ExportNamed,
	declaration: { readonly start: number }
): SourceEdit {
	return { start: node.start, end: declaration.start, text: '' };
}
