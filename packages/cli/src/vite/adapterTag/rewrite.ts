import MagicString from 'magic-string';
import type { ModuleTag } from './frameworks';
import type { Program } from './imports';

export const tagRuntimeId = 'virtual:makoo/adapter-tag';
const tagClose = '), __makoo_tag_value)';
const tagOpen = '/*#__PURE__*/ __makoo_tag((';

export type SourceEdit = {
	readonly start: number;
	readonly end: number;
	readonly text: string;
};

/** Moves the statement at `start`–`end`, with the text inserted at its ends, to `to`. */
export type SourceMove = {
	readonly start: number;
	readonly end: number;
	readonly to: number;
};

/**
 * Module AST → edits that wrap each exported own definition in a pure tag call. Destructured and
 * uninitialized bindings have no value at their definition to wrap, so they stay untagged. An
 * anonymous function or class initializing a binding keeps that binding's name. A function
 * declaration moves to the top of the module, where the statements above it can still use it.
 */
export function tagEdits(program: Program): readonly (SourceEdit | SourceMove)[] {
	const exported = ownExportNames(program);
	const edits: (SourceEdit | SourceMove)[] = [];
	const top = program.body[0]?.start;
	const hoist = (statement: { readonly start: number; readonly end: number }) => {
		if (top !== undefined && statement.start !== top) {
			edits.push({ start: statement.start, end: statement.end, to: top });
		}
	};
	for (const node of program.body) {
		const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
		if (!declaration) continue;

		if (declaration.type === 'VariableDeclaration') {
			for (const { id, init } of declaration.declarations) {
				if (id.type !== 'Identifier' || init === null || !exported.has(id.name)) continue;
				// An anonymous function takes its `name` from the binding; as a call argument it would not.
				const isAnonymous =
					init.type === 'ArrowFunctionExpression' ||
					((init.type === 'FunctionExpression' || init.type === 'ClassExpression') &&
						!init.id);
				const close = isAnonymous
					? `), __makoo_tag_value, ${JSON.stringify(id.name)})`
					: tagClose;
				edits.push(...insertAround(init, tagOpen, close));
			}
		} else if (
			(declaration.type === 'FunctionDeclaration' ||
				declaration.type === 'ClassDeclaration') &&
			declaration.id &&
			exported.has(declaration.id.name)
		) {
			const name = declaration.id.name;
			const isFunction = declaration.type === 'FunctionDeclaration';
			const close = isFunction ? `${tagClose};\n` : `${tagClose};`;
			edits.push(...insertAround(declaration, `let ${name} = ${tagOpen}`, close));
			if (isFunction) hoist(node);
		}

		if (node.type !== 'ExportDefaultDeclaration') continue;
		const defaultDeclaration = node.declaration;
		if (defaultDeclaration.type === 'Identifier') continue;

		if (
			(defaultDeclaration.type === 'FunctionDeclaration' ||
				defaultDeclaration.type === 'ClassDeclaration') &&
			defaultDeclaration.id
		) {
			const name = defaultDeclaration.id.name;
			edits.push(
				{
					start: node.start,
					end: defaultDeclaration.start,
					text: `let ${name} = ${tagOpen}`
				},
				{
					start: defaultDeclaration.end,
					end: defaultDeclaration.end,
					text: `${tagClose};\nexport { ${name} as default };`
				}
			);
			if (defaultDeclaration.type === 'FunctionDeclaration') {
				edits.push({ start: node.end, end: node.end, text: '\n' });
				hoist(node);
			}
		} else if (
			defaultDeclaration.type === 'FunctionDeclaration' ||
			defaultDeclaration.type === 'ClassDeclaration'
		) {
			edits.push(...insertAround(defaultDeclaration, tagOpen, `${tagClose};`));
		} else {
			edits.push(...insertAround(defaultDeclaration, tagOpen, tagClose));
		}
	}
	return edits;
}

/** Applies the edits and prepends the tag runtime import, adapter import and `__makoo_tag_value`. */
export function writeTag(
	code: string,
	edits: readonly (SourceEdit | SourceMove)[],
	file: string,
	tag: ModuleTag
): { code: string; map: ReturnType<MagicString['generateMap']> } {
	const output = new MagicString(code);
	const moves = edits.filter((edit) => 'to' in edit);
	for (const edit of edits) {
		if ('to' in edit) continue;
		if (edit.start !== edit.end) {
			output.overwrite(edit.start, edit.end, edit.text);
		} else if (moves.some((move) => move.start === edit.start)) {
			// Text in front of a moved statement has to travel with it.
			output.prependRight(edit.start, edit.text);
		} else {
			output.appendLeft(edit.start, edit.text);
		}
	}
	for (const move of moves) {
		output.move(move.start, move.end, move.to);
		// Without it, semicolon-free code on both sides of the old position joins into one statement.
		output.appendRight(move.end, ';');
	}
	output.prepend(`${tagValue(tag, file).join('\n')}\n`);
	return { code: output.toString(), map: output.generateMap({ hires: true }) };
}

/** Inserts `before` in front of `node` and `after` behind it. */
function insertAround(
	node: { readonly start: number; readonly end: number },
	before: string,
	after: string
): SourceEdit[] {
	return [
		{ start: node.start, end: node.start, text: before },
		{ start: node.end, end: node.end, text: after }
	];
}

/** Module AST → local names the module exports, excluding imported bindings. */
function ownExportNames(program: Program): ReadonlySet<string> {
	const imported = new Set<string>();
	for (const node of program.body) {
		if (node.type === 'ImportDeclaration') {
			for (const { local } of node.specifiers) imported.add(bindingName(local));
		}
	}

	const exported = new Set<string>();
	for (const node of program.body) {
		if (node.type === 'ExportNamedDeclaration') {
			if (node.declaration?.type === 'VariableDeclaration') {
				for (const { id } of node.declaration.declarations) {
					if (id.type === 'Identifier' && !imported.has(id.name)) exported.add(id.name);
				}
			} else if (
				node.declaration?.type === 'FunctionDeclaration' ||
				node.declaration?.type === 'ClassDeclaration'
			) {
				const name = node.declaration.id?.name;
				if (name && !imported.has(name)) exported.add(name);
			} else if (!node.source && !node.declaration) {
				for (const { local } of node.specifiers) {
					const name = bindingName(local);
					if (!imported.has(name)) exported.add(name);
				}
			}
		} else if (node.type === 'ExportDefaultDeclaration') {
			const declaration = node.declaration;
			if (declaration.type === 'Identifier' && !imported.has(declaration.name))
				exported.add(declaration.name);
		}
	}
	return exported;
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

/** Identifier or string-literal node → its name. */
function bindingName(
	node:
		| { readonly type: 'Identifier'; readonly name: string }
		| { readonly type: 'Literal' | 'StringLiteral'; readonly value: string }
): string {
	return node.type === 'Identifier' ? node.name : node.value;
}
