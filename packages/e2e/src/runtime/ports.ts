import net from 'node:net';
import { e2eErrors } from '../error/e2eErrors.ts';

export const LOOPBACK_HOST = '127.0.0.1';

export async function allocateFreePort(): Promise<number> {
	return new Promise<number>((resolve, reject) => {
		const probe = net.createServer();
		probe.once('error', (error) => {
			reject(
				e2eErrors.createArtifact('MAKOO_E2E_PORT_ALLOCATION_FAILED', {
					details: { action: 'allocate' },
					cause: error
				})
			);
		});
		probe.listen(0, LOOPBACK_HOST, () => {
			const addr = probe.address();
			if (!addr || typeof addr === 'string') {
				probe.close(() => {
					reject(
						e2eErrors.createArtifact('MAKOO_E2E_PORT_ALLOCATION_FAILED', {
							details: { action: 'inspect' }
						})
					);
				});
				return;
			}
			const { port } = addr;
			probe.close((closeError) => {
				if (closeError) {
					reject(
						e2eErrors.createArtifact('MAKOO_E2E_PORT_ALLOCATION_FAILED', {
							details: { action: 'release' },
							cause: closeError
						})
					);
					return;
				}
				resolve(port);
			});
		});
	});
}
