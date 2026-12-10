import { resolve } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineProject } from 'vitest/config';

export default defineProject({
	root: import.meta.dirname,
	plugins: [svelte({ compilerOptions: { runes: true }, configFile: false })],
	resolve: {
		conditions: ['browser'],
		alias: {
			'@makoojs/core': resolve(import.meta.dirname, '../core/src/index.ts')
		}
	},
	test: {
		name: 'svelte',
		environment: 'jsdom',
		include: ['test/**/*.test.ts']
	}
});
