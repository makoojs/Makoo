import net from 'node:net';
import { expect, test } from '@playwright/test';
import { allocateFreePort, LOOPBACK_HOST } from '../../src/runtime/ports.ts';

test('allocateFreePort returns an available loopback port that can be bound', async () => {
	const port = await allocateFreePort();
	expect(Number.isInteger(port)).toBe(true);
	expect(port).toBeGreaterThan(0);
	expect(port).toBeLessThanOrEqual(65535);

	const server = net.createServer();
	try {
		await new Promise<void>((resolve, reject) => {
			server.once('error', reject);
			server.listen(port, LOOPBACK_HOST, () => resolve());
		});
	} finally {
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
});
