import { defineE2eErrors, type E2eErrorsFor, type E2eErrorTable } from './defineE2eErrors.ts';

const e2eErrorTable = {
	// dynamic stage：共享文件锁供不同阶段复用，由调用方显式传入所属 stage
	MAKOO_E2E_LOCK_TIMEOUT: {
		message: (d: { lockDir: string }) => `timed out waiting for lock: ${d.lockDir}`
	},
	MAKOO_E2E_LOCK_FAILED: {
		message: (d: { action: 'prepare' | 'acquire' | 'release'; lockDir: string }) =>
			`failed to ${d.action} lock: ${d.lockDir}`
	},

	// artifact：端口分配与本地测试服务准备失败
	MAKOO_E2E_PORT_ALLOCATION_FAILED: {
		stage: 'artifact',
		message: (d: { action: 'allocate' | 'inspect' | 'release' }) =>
			`failed to ${d.action} free loopback port`
	},
	MAKOO_E2E_SERVER_ROUTE_INVALID: {
		stage: 'artifact',
		message: (d: { route: string }) =>
			`test server route must be a pathname starting with / without query or hash: ${d.route}`
	},
	MAKOO_E2E_SERVER_ROUTE_DUPLICATE: {
		stage: 'artifact',
		message: (d: { route: string }) => `test server route already registered: ${d.route}`
	},
	MAKOO_E2E_SERVER_FILE_UNREADABLE: {
		stage: 'artifact',
		message: (d: { file: string; reason: 'not-a-file' | 'unreadable' }) =>
			d.reason === 'not-a-file'
				? `test server target is not a regular file: ${d.file}`
				: `test server file is not readable: ${d.file}`
	},
	MAKOO_E2E_SERVER_LISTEN_FAILED: {
		stage: 'artifact',
		message: (d: { host: string; port: number }) =>
			`test server failed to listen on ${d.host}:${d.port}`
	},

	// install：用户脚本读取、头部解析与目标 URL 匹配校验失败
	MAKOO_E2E_USERSCRIPT_READ_FAILED: {
		stage: 'install',
		message: (d: { file: string }) => `failed to read userscript: ${d.file}`
	},
	MAKOO_E2E_USERSCRIPT_METADATA_MISSING: {
		stage: 'install',
		message: () => 'userscript is missing a metadata block'
	},
	MAKOO_E2E_USERSCRIPT_NAME_MISSING: {
		stage: 'install',
		message: () => 'userscript metadata has no @name'
	},
	MAKOO_E2E_USERSCRIPT_TARGET_INVALID: {
		stage: 'install',
		message: (d: { targetUrl: string }) => `target URL is not absolute: ${d.targetUrl}`
	},
	MAKOO_E2E_USERSCRIPT_RULES_MISSING: {
		stage: 'install',
		message: (d: { name: string }) => `${d.name} has no @match or @include`
	},
	MAKOO_E2E_USERSCRIPT_TARGET_MISMATCH: {
		stage: 'install',
		message: (d: { name: string; targetUrl: string; matches: string[]; includes: string[] }) =>
			`${d.name} metadata does not match ${d.targetUrl}. @match=[${d.matches.join(', ')}] @include=[${d.includes.join(', ')}]. The framework will not rewrite @match, @grant, or @run-at.`
	}
} satisfies E2eErrorTable;

/** The `@makoojs/e2e` error table: each code's stage and message defined once. */
export const e2eErrors = defineE2eErrors(e2eErrorTable);

export type E2eErrorCode = Extract<keyof typeof e2eErrorTable, string>;

/** A `StageError` narrowed by E2E code; `stage` and `details` follow the code. */
export type E2eError<C extends E2eErrorCode = E2eErrorCode> = E2eErrorsFor<typeof e2eErrorTable, C>;
