import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import lockfile from 'proper-lockfile';
import { e2eErrors } from '../error/e2eErrors.ts';
import type { FailureStage } from '../error/StageError.ts';

const DEFAULT_STALE_MS = 120_000;
const DEFAULT_WAIT_MS = 90_000;
const DEFAULT_POLL_MS = 150;

export interface FsLockOptions {
	stage?: FailureStage;
	staleMs?: number;
	waitMs?: number;
	pollMs?: number;
}

function isLockTimeoutError(error: unknown): boolean {
	if (!error || typeof error !== 'object') return false;
	return (
		(error as NodeJS.ErrnoException).code === 'ELOCKED' ||
		(error instanceof Error && error.message === 'RetryOperation timeout occurred')
	);
}

/**
 * Serializes critical sections across both concurrent in-process callers and
 * parallel worker processes via `proper-lockfile` (atomic lock directory with
 * heartbeat renewal, stale recovery, and exit cleanup).
 */
export async function withFsLock<T>(
	lockDir: string,
	run: () => Promise<T>,
	options?: FsLockOptions
): Promise<T> {
	const resolvedLockDir = path.resolve(lockDir);
	const stage = options?.stage ?? 'artifact';
	const staleMs = options?.staleMs ?? DEFAULT_STALE_MS;
	const waitMs = options?.waitMs ?? DEFAULT_WAIT_MS;
	const pollMs = options?.pollMs ?? DEFAULT_POLL_MS;
	const retryTimeout = Math.max(1, Math.min(pollMs, waitMs));

	try {
		await mkdir(path.dirname(resolvedLockDir), { recursive: true });
	} catch (error) {
		throw e2eErrors.create('MAKOO_E2E_LOCK_FAILED', {
			stage,
			details: { action: 'prepare', lockDir: resolvedLockDir },
			cause: error
		});
	}

	let release: () => Promise<void>;
	try {
		release = await lockfile.lock(resolvedLockDir, {
			lockfilePath: resolvedLockDir,
			realpath: false,
			stale: staleMs,
			retries: {
				forever: true,
				maxRetryTime: waitMs,
				factor: 1,
				minTimeout: retryTimeout,
				maxTimeout: retryTimeout,
				randomize: false
			}
		});
	} catch (error) {
		if (isLockTimeoutError(error)) {
			throw e2eErrors.create('MAKOO_E2E_LOCK_TIMEOUT', {
				stage,
				details: { lockDir: resolvedLockDir },
				cause: error
			});
		}
		throw e2eErrors.create('MAKOO_E2E_LOCK_FAILED', {
			stage,
			details: { action: 'acquire', lockDir: resolvedLockDir },
			cause: error
		});
	}

	try {
		return await run();
	} finally {
		await releaseLock(release, resolvedLockDir, stage);
	}
}

async function releaseLock(
	release: () => Promise<void>,
	resolvedLockDir: string,
	stage: FailureStage
): Promise<void> {
	try {
		await release();
	} catch (error) {
		throw e2eErrors.create('MAKOO_E2E_LOCK_FAILED', {
			stage,
			details: { action: 'release', lockDir: resolvedLockDir },
			cause: error
		});
	}
}
