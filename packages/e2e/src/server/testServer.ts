import { constants as fsConstants } from 'node:fs';
import { access, readFile, stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { e2eErrors } from '../error/e2eErrors.ts';
import { isStageError } from '../error/StageError.ts';
import { LOOPBACK_HOST } from '../runtime/ports.ts';

export interface TestServerRoute {
	route: string;
	file: string;
}

export interface TestServer {
	baseURL: string;
	boundPort: number;
	close(): Promise<void>;
}

export interface TestServerOptions {
	/** Port the local test server binds. Defaults to 0 to allocate a free ephemeral port. */
	port?: number;
	routes: ReadonlyArray<TestServerRoute>;
}

const CONTENT_TYPES: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8'
};

export async function startTestServer(options: TestServerOptions): Promise<TestServer> {
	const port = options.port ?? 0;

	const routes = new Map<string, string>();
	for (const { route, file } of options.routes) {
		if (!route.startsWith('/') || route.includes('?') || route.includes('#')) {
			throw e2eErrors.createArtifact('MAKOO_E2E_SERVER_ROUTE_INVALID', {
				details: { route }
			});
		}
		if (routes.has(route)) {
			throw e2eErrors.createArtifact('MAKOO_E2E_SERVER_ROUTE_DUPLICATE', {
				details: { route }
			});
		}
		try {
			const info = await stat(file);
			if (!info.isFile()) {
				throw e2eErrors.createArtifact('MAKOO_E2E_SERVER_FILE_UNREADABLE', {
					details: { file, reason: 'not-a-file' }
				});
			}
			await access(file, fsConstants.R_OK);
		} catch (error) {
			if (isStageError(error)) throw error;
			throw e2eErrors.createArtifact('MAKOO_E2E_SERVER_FILE_UNREADABLE', {
				details: { file, reason: 'unreadable' },
				cause: error
			});
		}
		routes.set(route, file);
	}

	let boundPort = port;

	const server = http.createServer((request, response) => {
		if (request.method !== 'GET' && request.method !== 'HEAD') {
			response.writeHead(405).end();
			return;
		}
		let url: URL;
		try {
			url = new URL(request.url as string, `http://${LOOPBACK_HOST}:${boundPort}`);
		} catch {
			response
				.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
				.end('bad request');
			return;
		}
		const file = routes.get(url.pathname);
		if (!file) {
			response
				.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
				.end('not found');
			return;
		}
		const headers = {
			'content-type': CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream',
			'cache-control': 'no-store'
		};
		if (request.method === 'HEAD') {
			response.writeHead(200, headers).end();
			return;
		}
		readFile(file).then(
			(body) => {
				response.writeHead(200, headers).end(body);
			},
			() => {
				response
					.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
					.end('read error');
			}
		);
	});

	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(port, LOOPBACK_HOST, () => {
			server.off('error', reject);
			const addr = server.address();
			if (!addr || typeof addr === 'string') {
				reject(new Error(`unexpected address after listen on ${LOOPBACK_HOST}:${port}`));
				return;
			}
			boundPort = addr.port;
			resolve();
		});
	}).catch((error: unknown) => {
		throw e2eErrors.createArtifact('MAKOO_E2E_SERVER_LISTEN_FAILED', {
			details: { host: LOOPBACK_HOST, port },
			cause: error
		});
	});

	return {
		baseURL: `http://${LOOPBACK_HOST}:${boundPort}`,
		boundPort,
		close: () =>
			new Promise((resolve, reject) => {
				server.close((error) => (error ? reject(error) : resolve()));
			})
	};
}
