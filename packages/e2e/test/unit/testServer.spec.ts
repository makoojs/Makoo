import { mkdir, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { LOOPBACK_HOST } from '../../src/runtime/ports.ts';
import { startTestServer } from '../../src/server/testServer.ts';
import { withTempDir } from '../utils/tempDir.ts';

test('startTestServer binds port 0 and serves registered routes with content types and no-store caching', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const htmlFile = path.join(dir, 'index.html');
		const scriptFile = path.join(dir, 'demo.user.js');
		const cssFile = path.join(dir, 'style.css');
		const jsonFile = path.join(dir, 'data.json');
		const binFile = path.join(dir, 'payload.bin');
		await writeFile(htmlFile, '<!doctype html><main>hello</main>', 'utf8');
		await writeFile(
			scriptFile,
			'// ==UserScript==\n// @name Demo\n// ==/UserScript==\n',
			'utf8'
		);
		await writeFile(cssFile, 'body { color: red; }', 'utf8');
		await writeFile(jsonFile, '{"ok":true}', 'utf8');
		await writeFile(binFile, 'raw', 'utf8');

		const server = await startTestServer({
			port: 0,
			routes: [
				{ route: '/', file: htmlFile },
				{ route: '/scripts/demo.user.js', file: scriptFile },
				{ route: '/assets/style.css', file: cssFile },
				{ route: '/api/data.json', file: jsonFile },
				{ route: '/health', file: binFile }
			]
		});

		try {
			expect(server.boundPort).toBeGreaterThan(0);
			expect(server.baseURL).toBe(`http://${LOOPBACK_HOST}:${server.boundPort}`);

			const page = await fetch(`${server.baseURL}/`);
			expect(page.status).toBe(200);
			expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
			expect(page.headers.get('cache-control')).toBe('no-store');
			expect(await page.text()).toBe('<!doctype html><main>hello</main>');

			const script = await fetch(`${server.baseURL}/scripts/demo.user.js`);
			expect(script.status).toBe(200);
			expect(script.headers.get('content-type')).toBe('text/javascript; charset=utf-8');

			const css = await fetch(`${server.baseURL}/assets/style.css`);
			expect(css.status).toBe(200);
			expect(css.headers.get('content-type')).toBe('text/css; charset=utf-8');

			const json = await fetch(`${server.baseURL}/api/data.json`);
			expect(json.status).toBe(200);
			expect(json.headers.get('content-type')).toBe('application/json; charset=utf-8');

			const customHealth = await fetch(`${server.baseURL}/health`);
			expect(customHealth.status).toBe(200);
			expect(customHealth.headers.get('content-type')).toBe('application/octet-stream');
			expect(await customHealth.text()).toBe('raw');
		} finally {
			await server.close();
		}
	});
});

test('startTestServer serves HEAD requests with headers and an empty body', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const htmlFile = path.join(dir, 'index.html');
		await writeFile(htmlFile, '<p>ok</p>', 'utf8');

		const server = await startTestServer({
			routes: [{ route: '/', file: htmlFile }]
		});

		try {
			const head = await fetch(`${server.baseURL}/`, { method: 'HEAD' });
			expect(head.status).toBe(200);
			expect(head.headers.get('content-type')).toBe('text/html; charset=utf-8');
			expect(await head.text()).toBe('');
		} finally {
			await server.close();
		}
	});
});

test('startTestServer returns 404 for unregistered routes', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const htmlFile = path.join(dir, 'index.html');
		await writeFile(htmlFile, '<p>ok</p>', 'utf8');

		const server = await startTestServer({
			routes: [{ route: '/', file: htmlFile }]
		});

		try {
			const response = await fetch(`${server.baseURL}/missing`);
			expect(response.status).toBe(404);
		} finally {
			await server.close();
		}
	});
});

test('startTestServer returns 405 for unsupported HTTP methods', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const htmlFile = path.join(dir, 'index.html');
		await writeFile(htmlFile, '<p>ok</p>', 'utf8');

		const server = await startTestServer({
			routes: [{ route: '/', file: htmlFile }]
		});

		try {
			const response = await fetch(`${server.baseURL}/`, { method: 'POST' });
			expect(response.status).toBe(405);
		} finally {
			await server.close();
		}
	});
});

test('startTestServer returns 400 on malformed request URLs without crashing', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const htmlFile = path.join(dir, 'index.html');
		await writeFile(htmlFile, '<p>ok</p>', 'utf8');

		const server = await startTestServer({
			routes: [{ route: '/', file: htmlFile }]
		});

		try {
			const rawResponse = await new Promise<string>((resolve, reject) => {
				const socket = net.createConnection(
					{ host: LOOPBACK_HOST, port: server.boundPort },
					() => {
						socket.write(
							'GET http://[::1 HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n'
						);
					}
				);
				let data = '';
				socket.setEncoding('utf8');
				socket.on('data', (chunk) => {
					data += chunk;
				});
				socket.once('error', reject);
				socket.once('end', () => resolve(data));
			});
			expect(rawResponse).toContain('HTTP/1.1 400');
		} finally {
			await server.close();
		}
	});
});

test('startTestServer returns 500 without crashing if a registered file disappears after startup', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const htmlFile = path.join(dir, 'ephemeral.html');
		await writeFile(htmlFile, '<p>gone soon</p>', 'utf8');

		const server = await startTestServer({
			routes: [{ route: '/', file: htmlFile }]
		});

		try {
			await rm(htmlFile);
			const response = await fetch(`${server.baseURL}/`);
			expect(response.status).toBe(500);
		} finally {
			await server.close();
		}
	});
});

test('startTestServer rejects duplicate route registrations at artifact stage', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const htmlFile = path.join(dir, 'index.html');
		await writeFile(htmlFile, '<p>ok</p>', 'utf8');

		await expect(
			startTestServer({
				routes: [
					{ route: '/dup', file: htmlFile },
					{ route: '/dup', file: htmlFile }
				]
			})
		).rejects.toMatchObject({
			name: 'StageError',
			stage: 'artifact',
			code: 'MAKOO_E2E_SERVER_ROUTE_DUPLICATE',
			details: { route: '/dup' }
		});
	});
});

test('startTestServer rejects routes without a leading slash or containing query/hash characters', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const htmlFile = path.join(dir, 'index.html');
		await writeFile(htmlFile, '<p>ok</p>', 'utf8');

		for (const badRoute of ['no-slash', '/page?x=1', '/page#section']) {
			await expect(
				startTestServer({
					routes: [{ route: badRoute, file: htmlFile }]
				})
			).rejects.toMatchObject({
				name: 'StageError',
				stage: 'artifact',
				code: 'MAKOO_E2E_SERVER_ROUTE_INVALID',
				details: { route: badRoute }
			});
		}
	});
});

test('startTestServer rejects missing files at artifact stage with cause', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const missingFile = path.join(dir, 'missing.html');
		await expect(
			startTestServer({
				routes: [{ route: '/', file: missingFile }]
			})
		).rejects.toMatchObject({
			name: 'StageError',
			stage: 'artifact',
			code: 'MAKOO_E2E_SERVER_FILE_UNREADABLE',
			details: { file: missingFile, reason: 'unreadable' },
			cause: expect.objectContaining({ code: 'ENOENT' })
		});
	});
});

test('startTestServer rejects directories registered as files at artifact stage', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const subDir = path.join(dir, 'nested');
		await mkdir(subDir);

		await expect(
			startTestServer({
				routes: [{ route: '/', file: subDir }]
			})
		).rejects.toMatchObject({
			name: 'StageError',
			stage: 'artifact',
			code: 'MAKOO_E2E_SERVER_FILE_UNREADABLE',
			details: { file: subDir, reason: 'not-a-file' }
		});
	});
});

test('startTestServer wraps listen errors at artifact stage with cause', async () => {
	await withTempDir('makoo-e2e-server-', async (dir) => {
		const htmlFile = path.join(dir, 'index.html');
		await writeFile(htmlFile, '<p>ok</p>', 'utf8');

		const first = await startTestServer({
			port: 0,
			routes: [{ route: '/', file: htmlFile }]
		});

		try {
			await expect(
				startTestServer({
					port: first.boundPort,
					routes: [{ route: '/', file: htmlFile }]
				})
			).rejects.toMatchObject({
				name: 'StageError',
				stage: 'artifact',
				code: 'MAKOO_E2E_SERVER_LISTEN_FAILED',
				details: { host: LOOPBACK_HOST, port: first.boundPort },
				cause: expect.objectContaining({ code: 'EADDRINUSE' })
			});
		} finally {
			await first.close();
		}
	});
});
