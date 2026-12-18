import { resolve } from 'node:path';
import { defineProject } from 'vitest/config';

export default defineProject({
	root: import.meta.dirname,
	resolve: {
		alias: {
			'@makoojs/core': resolve(import.meta.dirname, '../core/src/index.ts'),
			'@makoojs/react': resolve(import.meta.dirname, '../react/src/index.ts')
		}
	},
	test: {
		name: 'vue',
		environment: 'jsdom',
		include: ['test/**/*.test.ts']
	}
});
