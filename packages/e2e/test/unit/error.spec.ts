import { expect, test } from '@playwright/test';
import { e2eErrors } from '../../src/error/e2eErrors.ts';
import { isStageError, StageError } from '../../src/error/StageError.ts';

test('StageError keeps message, stage, code, optional details, and cause', () => {
	const plain = new StageError('something failed', {
		stage: 'artifact',
		code: 'MAKOO_E2E_SERVER_ROUTE_DUPLICATE'
	});

	expect(plain).toBeInstanceOf(Error);
	expect(plain).toBeInstanceOf(StageError);
	expect(isStageError(plain)).toBe(true);
	expect(plain.name).toBe('StageError');
	expect(plain.message).toBe('something failed');
	expect(plain.stage).toBe('artifact');
	expect(plain.code).toBe('MAKOO_E2E_SERVER_ROUTE_DUPLICATE');
	expect(Object.hasOwn(plain, 'cause')).toBe(false);
	expect(Object.hasOwn(plain, 'details')).toBe(false);

	const root = new Error('root problem');
	const detailed = new StageError('outer error', {
		stage: 'install',
		code: 'MAKOO_E2E_USERSCRIPT_READ_FAILED',
		details: { file: '/tmp/a.user.js' },
		cause: root
	});

	expect(detailed.details).toEqual({ file: '/tmp/a.user.js' });
	expect(detailed.cause).toBe(root);
});

test('isStageError rejects plain errors, primitives, and null', () => {
	expect(isStageError(new Error('plain'))).toBe(false);
	expect(isStageError({ code: 'MAKOO_E2E_LOCK_TIMEOUT', stage: 'artifact' })).toBe(false);
	expect(isStageError(null)).toBe(false);
	expect(isStageError('error')).toBe(false);
});

test('e2eErrors.create builds caller-staged errors with details and cause', () => {
	const cause = new Error('ELOCKED');
	const error = e2eErrors.create('MAKOO_E2E_LOCK_TIMEOUT', {
		stage: 'permission',
		details: { lockDir: '/tmp/demo.lock' },
		cause
	});

	expect(isStageError(error)).toBe(true);
	expect(error.stage).toBe('permission');
	expect(error.code).toBe('MAKOO_E2E_LOCK_TIMEOUT');
	expect(error.details).toEqual({ lockDir: '/tmp/demo.lock' });
	expect(error.cause).toBe(cause);
	expect(error.message).toContain('/tmp/demo.lock');
});

test('e2eErrors.createArtifact pins stage to artifact and formats table messages', () => {
	const error = e2eErrors.createArtifact('MAKOO_E2E_SERVER_ROUTE_DUPLICATE', {
		details: { route: '/app' }
	});

	expect(error.stage).toBe('artifact');
	expect(error.code).toBe('MAKOO_E2E_SERVER_ROUTE_DUPLICATE');
	expect(error.details).toEqual({ route: '/app' });
	expect(error.message).toContain('/app');
});

test('e2eErrors.createInstall supports detail-less and detailed install errors', () => {
	const missingName = e2eErrors.createInstall('MAKOO_E2E_USERSCRIPT_NAME_MISSING');
	expect(missingName.stage).toBe('install');
	expect(missingName.code).toBe('MAKOO_E2E_USERSCRIPT_NAME_MISSING');
	expect(missingName.details).toBeUndefined();
	expect(missingName.message).toBe('userscript metadata has no @name');

	const mismatch = e2eErrors.createInstall('MAKOO_E2E_USERSCRIPT_TARGET_MISMATCH', {
		details: {
			name: 'Demo',
			targetUrl: 'https://other.test/',
			matches: ['http://127.0.0.1/*'],
			includes: []
		}
	});
	expect(mismatch.stage).toBe('install');
	expect(mismatch.code).toBe('MAKOO_E2E_USERSCRIPT_TARGET_MISMATCH');
	expect(mismatch.details.name).toBe('Demo');
	expect(mismatch.message).toContain('https://other.test/');
});
