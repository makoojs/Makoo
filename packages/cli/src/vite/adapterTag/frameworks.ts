const adapters: Partial<Record<Framework, AdapterExport>> = {
	preact: { package: '@makoojs/preact', name: 'preactAdapter' },
	vue: { package: '@makoojs/vue', name: 'vueAdapter' },
	react: { package: '@makoojs/react', name: 'reactAdapter' },
	svelte: { package: '@makoojs/svelte', name: 'svelteAdapter' }
};

/** Every framework the plugin recognizes; the order is the order an ambiguous tag lists them in. */
const frameworks = ['react', 'preact', 'vue', 'solid', 'svelte'] as const;

/**
 * Imports that render with a framework; utilities such as `@vue/reactivity` or `solid-js/store` don't count.
 * It receives package imports and project module ids, so rules must not accidentally match an absolute path.
 */
const renderImports: Record<Framework, (specifier: string) => boolean> = {
	react: (specifier) =>
		['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom'].includes(specifier) ||
		specifier.startsWith('react-dom/'),
	preact: (specifier) =>
		['preact', 'preact/jsx-runtime', 'preact/jsx-dev-runtime', 'preact/compat'].includes(
			specifier
		),
	vue: (specifier) =>
		['vue', '@vue/runtime-dom', '@vue/runtime-core'].includes(specifier) ||
		/[?&]vue&type=template(?:&|$)/.test(specifier),
	solid: (specifier) => ['solid-js/web', 'solid-js/h', 'solid-js/html'].includes(specifier),
	svelte: (specifier) => specifier === 'svelte/internal/client'
};

/** What a module's exports are tagged with, before the module's file path is added. */
export type ModuleTag =
	| {
			readonly status: 'resolved';
			readonly framework: Framework;
			readonly adapter: AdapterExport;
	  }
	| { readonly status: 'ambiguous'; readonly frameworks: readonly Framework[] }
	| { readonly status: 'unsupported'; readonly framework: Framework }
	| { readonly status: 'not-installed'; readonly framework: Framework; readonly package: string };

export type AdapterExport = { readonly package: string; readonly name: string };

export type Framework = (typeof frameworks)[number];

/** Tags a module by the framework runtimes it imports; undefined when it renders with none. */
export async function classify(
	imports: readonly string[],
	isInstalled: (adapterPackage: string) => Promise<boolean>
): Promise<ModuleTag | undefined> {
	const [framework, ...others] = frameworks.filter((candidate) =>
		imports.some((specifier) => renderImports[candidate](specifier))
	);
	if (!framework) return undefined;
	if (others.length > 0) return { status: 'ambiguous', frameworks: [framework, ...others] };
	const adapter = adapters[framework];
	if (!adapter) return { status: 'unsupported', framework };
	if (!(await isInstalled(adapter.package))) {
		return { status: 'not-installed', framework, package: adapter.package };
	}
	return { status: 'resolved', framework, adapter };
}
