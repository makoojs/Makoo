import { resolve } from 'node:path';
import { defineProject, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(
	viteConfig,
	defineProject({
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
	})
);
