import path from 'node:path';
import { type Environment, isCSSRequest, type Plugin } from 'vite';
import { classify } from './frameworks';
import { devDepsOptimizer, resolveImport, staticImports, stripQuery } from './imports';
import { tagEdits, tagRuntimeId, writeTag } from './rewrite';

const resolvedTagRuntimeId = `\0${tagRuntimeId}`;

const tagRuntime = `
const key = Symbol.for('makoo.adapter');
export function tagComponent(value, tag, name) {
	if (typeof value === 'function' || (typeof value === 'object' && value !== null)) {
		try {
			if (value[key] === undefined) value[key] = tag;
		} catch {}
	}
	if (name !== undefined && value.name === '') {
		Object.defineProperty(value, 'name', { value: name, configurable: true });
	}
	return value;
}
`;

/**
 * Tags the components each project module exports with the adapter that mounts them, judged by the
 * framework runtimes its compiled code imports. Core reads the tag when a declaration omits `adapter`.
 */
export function adapterTag(): Plugin {
	return {
		name: 'makoo:adapter-tag',
		enforce: 'post',
		resolveId: (id) => (id === tagRuntimeId ? resolvedTagRuntimeId : undefined),
		load: (id) => (id === resolvedTagRuntimeId ? tagRuntime : undefined),
		async transform(code, id) {
			if (isCSSRequest(id)) return;
			const file = projectFile(this.environment, id);
			if (file === undefined) return;

			const program = this.parse(code);
			const edits = tagEdits(program);
			if (edits.length === 0) return;

			const loaded = await Promise.all(
				staticImports(program).map((specifier) => resolveImport(this, specifier, id))
			);
			const tag = await classify(
				loaded.filter((specifier) => specifier !== undefined),
				async (adapterPackage) => (await this.resolve(adapterPackage, id)) !== null
			);
			if (tag) return writeTag(code, edits, file, tag);
		}
	};
}

/** Root-relative path of a project source module; undefined for virtual modules and dependencies. */
function projectFile(environment: Environment, id: string): string | undefined {
	if (id.startsWith('\0')) return undefined;
	const file = stripQuery(id);
	const relative = path.relative(environment.config.root, file);
	const segments = relative.split(path.sep);
	if (path.isAbsolute(relative) || segments[0] === '..' || segments.includes('node_modules')) {
		return undefined;
	}
	if (devDepsOptimizer(environment)?.isOptimizedDepFile(file)) return undefined;
	return segments.join('/');
}
