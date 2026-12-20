import { type Environment, parseSync } from 'vite';
import { describe, expect, it } from 'vitest';
import { loadedImport, resolveImport, staticImports } from '../../../src/vite/adapterTag/imports';

describe('staticImports', () => {
	it('collects imports and re-exports with sources but ignores dynamic imports', () => {
		const { program } = parseSync(
			'src/main.ts',
			`
			import React from 'react';
			export { value } from './value';
			export * from './all';
			import('./dynamic');
		`
		);

		expect(staticImports(program)).toEqual(['react', './value', './all']);
	});
});

describe('loadedImport', () => {
	it('keeps the subpath when the import resolves inside the same package', () => {
		expect(loadedImport('react/jsx-runtime', '/p/node_modules/react/jsx-runtime.js')).toBe(
			'react/jsx-runtime'
		);
		expect(loadedImport('@vue/runtime-dom', '/p/node_modules/@vue/runtime-dom/dist/x.js')).toBe(
			'@vue/runtime-dom'
		);
	});

	it('uses the innermost package of a pnpm path', () => {
		expect(
			loadedImport('vue', '/p/node_modules/.pnpm/vue@3.5.0/node_modules/vue/dist/vue.mjs')
		).toBe('vue');
	});

	it('uses the target package when an alias points the import elsewhere', () => {
		expect(loadedImport('react', '/p/node_modules/preact/compat/dist/compat.module.js')).toBe(
			'preact'
		);
	});

	it('returns undefined for project files', () => {
		expect(loadedImport('./Panel.vue', '/p/src/Panel.vue')).toBeUndefined();
	});
});

describe('resolveImport', () => {
	const preBundledReact = '/p/node_modules/.vite/deps/react.js';
	const environment = {
		mode: 'dev',
		depsOptimizer: {
			isOptimizedDepFile: (file: string) => file === preBundledReact,
			metadata: {
				depInfoList: [
					{
						id: 'react',
						file: preBundledReact,
						src: '/p/node_modules/preact/compat/dist/compat.module.js'
					}
				]
			}
		}
	} as unknown as Environment;
	const contextFor = (resolved: { id: string; external?: boolean } | null) => ({
		environment,
		resolve: async () => resolved as never
	});

	it('keeps the specifier of an unresolved or external import', async () => {
		expect(await resolveImport(contextFor(null), 'vue', '/p/src/A.tsx')).toBe('vue');
		expect(
			await resolveImport(contextFor({ id: 'vue', external: true }), 'vue', '/p/src/A.tsx')
		).toBe('vue');
	});

	it('reads a pre-bundled file through the package file it was built from', async () => {
		const resolved = { id: `${preBundledReact}?v=1a2b3c` };
		expect(await resolveImport(contextFor(resolved), 'react', '/p/src/A.tsx')).toBe('preact');
	});

	it('keeps resolved project module ids', async () => {
		const templateId = '/p/src/Ext.html?vue&type=template&src=true&lang.js';
		expect(
			await resolveImport(
				contextFor({ id: templateId }),
				'./Ext.html?vue&type=template&src=true&lang.js',
				'/p/src/A.vue'
			)
		).toBe(templateId);
		expect(
			await resolveImport(contextFor({ id: '/p/src/shims/vue.ts' }), 'vue', '/p/src/A.ts')
		).toBe('/p/src/shims/vue.ts');
	});
});
