import type { DevEnvironment, Environment, Rollup } from 'vite';

export type Program = ReturnType<Rollup.PluginContext['parse']>;

type ResolveContext = {
	readonly environment: Environment;
	readonly resolve: Rollup.PluginContext['resolve'];
};

/** Resolves imports as Vite loads them; external imports keep their specifier and project files keep their resolved id. */
export async function resolveImport(
	context: ResolveContext,
	specifier: string,
	importer: string
): Promise<string | undefined> {
	const resolved = await context.resolve(specifier, importer);
	if (!resolved || resolved.external) return specifier;

	const file = stripQuery(resolved.id);
	const optimizer = devDepsOptimizer(context.environment);
	// A pre-bundled file is named by Vite; its metadata keeps the package file it was built from.
	const source = optimizer?.isOptimizedDepFile(file)
		? optimizer.metadata.depInfoList.find((dep) => dep.file === file)?.src
		: file;
	return source === undefined ? undefined : (loadedImport(specifier, source) ?? resolved.id);
}

export function staticImports(program: Program): string[] {
	return program.body.flatMap((node) => {
		if (node.type === 'ImportDeclaration') return [node.source.value];
		if (
			(node.type === 'ExportNamedDeclaration' || node.type === 'ExportAllDeclaration') &&
			node.source
		)
			return [node.source.value];
		return [];
	});
}

export function devDepsOptimizer(environment: Environment): DevEnvironment['depsOptimizer'] {
	return environment.mode === 'dev' ? environment.depsOptimizer : undefined;
}

/**
 * The package import a module really loads, or undefined for project files.
 * Keeps the written specifier (and its subpath) unless an alias points it at another package.
 */
export function loadedImport(specifier: string, file: string): string | undefined {
	const resolvedPackage = packageInPath(file);
	if (resolvedPackage === undefined) return undefined;
	return resolvedPackage === packageName(specifier) ? specifier : resolvedPackage;
}

export function stripQuery(id: string): string {
	return id.replace(/[?#].*$/, '');
}

function packageInPath(file: string): string | undefined {
	return /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(file.replaceAll('\\', '/'))?.[1];
}

function packageName(specifier: string): string {
	const [first, second] = specifier.split('/');
	return first.startsWith('@') ? `${first}/${second}` : first;
}
