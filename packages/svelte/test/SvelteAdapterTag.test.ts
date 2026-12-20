// @vitest-environment node

import path from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build, createServer } from 'vite';
import { describe, expect, it } from 'vitest';
import { adapterTag } from '../../cli/src/vite/adapterTag';

const packageRoot = path.resolve(__dirname, '..');

describe('adapterTag with compiled Svelte components', () => {
	it('leaves a Svelte component as a hoisted function declaration in dev', async () => {
		const server = await createServer({
			root: packageRoot,
			logLevel: 'silent',
			configFile: false,
			plugins: [svelte(), adapterTag()],
			server: { middlewareMode: true }
		});
		try {
			const result = await server.environments.client.transformRequest(
				'/test/components/SvelteProps.svelte'
			);
			expect(result?.code).toMatch(/^function SvelteProps\(/m);
			expect(result?.code).not.toContain('__makoo_tag');
		} finally {
			await server.close();
		}
	});

	it('does not tag a Svelte component in production build', async () => {
		const output = await build({
			root: packageRoot,
			logLevel: 'silent',
			configFile: false,
			plugins: [svelte(), adapterTag()],
			build: {
				write: false,
				minify: false,
				lib: {
					entry: path.join(packageRoot, 'test/components/SvelteProps.svelte'),
					formats: ['es']
				},
				rolldownOptions: {
					external: [/^svelte(\/|$)/]
				}
			}
		});
		const outputs = Array.isArray(output) ? output : [output];
		const code = outputs
			.flatMap((bundle) => ('output' in bundle ? bundle.output : []))
			.filter((item) => item.type === 'chunk')
			.map((chunk) => chunk.code)
			.join('\n');

		expect(code).toContain('SvelteProps');
		expect(code).not.toContain('__makoo_tag');
		expect(code).not.toContain('makoo.adapter');
	});
});
