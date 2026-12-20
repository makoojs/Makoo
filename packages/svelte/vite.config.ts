import { resolve } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

export default defineConfig({
	root: import.meta.dirname,
	build: {
		outDir: 'dist',
		lib: {
			entry: resolve(import.meta.dirname, 'src/index.ts'),
			formats: ['es', 'cjs'],
			fileName: 'index'
		},
		rollupOptions: {
			external: ['@makoojs/core', 'svelte', 'svelte/reactivity']
		}
	},
	plugins: [
		svelte({ compilerOptions: { runes: true }, configFile: false }),
		dts({
			entryRoot: 'src',
			aliasesExclude: ['@makoojs/core'],
			include: ['src/**/*.ts'],
			rollupTypes: false,
			outDir: 'dist',
			tsconfigPath: resolve(import.meta.dirname, 'tsconfig.json')
		})
	]
});
