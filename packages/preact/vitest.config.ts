import { resolve } from 'node:path';
import { defineProject } from 'vitest/config';

export default defineProject({
	root: import.meta.dirname,
	resolve: {
		alias: {
			'@makoojs/core': resolve(import.meta.dirname, '../core/src/index.ts')
		}
	},
	test: {
		name: 'preact',
		environment: 'jsdom',
		include: ['test/**/*.test.ts']
	}
});
