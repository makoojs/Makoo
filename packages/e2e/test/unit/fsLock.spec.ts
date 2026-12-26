import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { withFsLock } from '../../src/runtime/fsLock.ts';
import { withTempDir } from '../utils/tempDir.ts';

test('withFsLock serializes concurrent in-process callers', async () => {
	await withTempDir('makoo-e2e-lock-', async (dir) => {
		const lockDir = path.join(dir, 'shared.lock');
		const events: string[] = [];
		let active = 0;
		let maxActive = 0;

		await Promise.all([
			withFsLock(
				lockDir,
				async () => {
					active += 1;
					maxActive = Math.max(maxActive, active);
					events.push('first:start');
					await new Promise((resolve) => setTimeout(resolve, 60));
					events.push('first:end');
					active -= 1;
				},
				{ pollMs: 15 }
			),
			withFsLock(
				lockDir,
				async () => {
					active += 1;
					maxActive = Math.max(maxActive, active);
					events.push('second:start');
					await new Promise((resolve) => setTimeout(resolve, 20));
					events.push('second:end');
					active -= 1;
				},
				{ pollMs: 15 }
			)
		]);

		expect(maxActive).toBe(1);
		expect([
			['first:start', 'first:end', 'second:start', 'second:end'],
			['second:start', 'second:end', 'first:start', 'first:end']
		]).toContainEqual(events);
	});
});

test('withFsLock waits until a cross-process holder releases the lock', async () => {
	await withTempDir('makoo-e2e-lock-', async (dir) => {
		const lockDir = path.join(dir, 'cross-proc.lock');
		const markerFile = path.join(dir, 'released.marker');
		const holderScript = `
			const fs = require('node:fs');
			const [lockDir, markerFile] = process.argv.slice(1);
			fs.mkdirSync(lockDir);
			process.stdout.write('LOCKED\\n');
			setTimeout(() => {
				fs.writeFileSync(markerFile, 'released');
				fs.rmSync(lockDir, { recursive: true, force: true });
			}, 200);
		`;

		const child = spawn(process.execPath, ['-e', holderScript, lockDir, markerFile], {
			stdio: ['ignore', 'pipe', 'pipe']
		});

		const exitPromise = new Promise<number | null>((resolve, reject) => {
			child.once('error', reject);
			child.once('exit', (code) => resolve(code));
		});

		await new Promise<void>((resolve, reject) => {
			let out = '';
			child.stdout.on('data', (chunk: Buffer) => {
				out += chunk.toString('utf8');
				if (out.includes('LOCKED')) resolve();
			});
			child.once('error', reject);
			child.once('exit', (code) => {
				if (!out.includes('LOCKED')) {
					reject(new Error(`lock holder exited before acquiring lock with code ${code}`));
				}
			});
		});

		let markerExistedWhenAcquired = false;
		await withFsLock(
			lockDir,
			async () => {
				markerExistedWhenAcquired = existsSync(markerFile);
			},
			{ pollMs: 25, waitMs: 5_000, staleMs: 30_000 }
		);

		expect(await exitPromise).toBe(0);
		expect(markerExistedWhenAcquired).toBe(true);
	});
});

test('withFsLock reclaims a stale lock directory automatically', async () => {
	await withTempDir('makoo-e2e-lock-', async (dir) => {
		const lockDir = path.join(dir, 'stale.lock');
		await mkdir(lockDir);
		const oldTime = new Date(Date.now() - 60_000);
		await utimes(lockDir, oldTime, oldTime);

		const result = await withFsLock(lockDir, async () => 'acquired', {
			staleMs: 2_000,
			waitMs: 2_000,
			pollMs: 20
		});

		expect(result).toBe('acquired');
	});
});

test('withFsLock throws StageError with MAKOO_E2E_LOCK_TIMEOUT when lock stays held past waitMs', async () => {
	await withTempDir('makoo-e2e-lock-', async (dir) => {
		const lockDir = path.join(dir, 'busy.lock');
		await mkdir(lockDir);

		await expect(
			withFsLock(lockDir, async () => 'never', {
				stage: 'permission',
				staleMs: 60_000,
				waitMs: 80,
				pollMs: 20
			})
		).rejects.toMatchObject({
			name: 'StageError',
			stage: 'permission',
			code: 'MAKOO_E2E_LOCK_TIMEOUT',
			details: { lockDir }
		});
	});
});

test('withFsLock wraps non-lock acquire failures in StageError with cause', async () => {
	await withTempDir('makoo-e2e-lock-', async (dir) => {
		const readOnlyDir = path.join(dir, 'readonly');
		await mkdir(readOnlyDir);
		await chmod(readOnlyDir, 0o555);
		const lockDir = path.join(readOnlyDir, 'child.lock');
		try {
			await expect(
				withFsLock(lockDir, async () => 'never', {
					stage: 'install',
					waitMs: 60,
					pollMs: 20
				})
			).rejects.toMatchObject({
				name: 'StageError',
				stage: 'install',
				code: 'MAKOO_E2E_LOCK_FAILED',
				details: { action: 'acquire', lockDir },
				cause: expect.objectContaining({ code: 'EACCES' })
			});
		} finally {
			await chmod(readOnlyDir, 0o755);
		}
	});
});

test('withFsLock wraps parent directory preparation failures in StageError with cause', async () => {
	await withTempDir('makoo-e2e-lock-', async (dir) => {
		const blockingFile = path.join(dir, 'not-a-dir');
		await writeFile(blockingFile, 'x', 'utf8');
		const lockDir = path.join(blockingFile, 'child.lock');

		await expect(
			withFsLock(lockDir, async () => 'never', {
				stage: 'install',
				waitMs: 500
			})
		).rejects.toMatchObject({
			name: 'StageError',
			stage: 'install',
			code: 'MAKOO_E2E_LOCK_FAILED',
			details: { action: 'prepare', lockDir },
			cause: expect.objectContaining({ code: 'EEXIST' })
		});
	});
});
