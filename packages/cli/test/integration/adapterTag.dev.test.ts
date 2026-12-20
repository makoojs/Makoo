// @vitest-environment node

import { createServer, type ViteDevServer } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { adapterTag } from '../../src/vite/adapterTag';
import { cleanupTempProjects, trackProject } from '../utils/tempProject';

let server: ViteDevServer | undefined;

afterAll(async () => {
	await server?.close();
	await cleanupTempProjects();
});

describe('adapter tag dev server', () => {
	it('serves a direct CSS request without parsing it as JavaScript', async () => {
		const root = await trackProject({
			'package.json': JSON.stringify({ type: 'module' }),
			'src/style.css': 'body { color: red; }\n'
		});
		server = await createServer({
			root,
			logLevel: 'silent',
			configFile: false,
			plugins: [adapterTag()],
			server: { middlewareMode: true }
		});

		const result = await server.environments.client.transformRequest('/src/style.css?direct');
		expect(result?.code).toContain('body { color: red; }');
	});
});
