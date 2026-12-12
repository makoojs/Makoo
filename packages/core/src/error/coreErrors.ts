import type { UnresolvedAdapterTag } from '../adapter/adapterTag';
import { defineMakooErrors, type MakooErrorsFor, type MakooErrorTable } from './defineMakooErrors';

const coreErrorTable = {
	// configuration：声明错误在批处理开始前抛出；setup 内的误用在调用处同步抛出
	MAKOO_ADAPTER_UNRESOLVED: {
		category: 'configuration',
		message: (
			d: { name: string } & (UnresolvedAdapterTag | { readonly status: 'untagged' })
		) => {
			const prefix = `Cannot determine the adapter for "${d.name}"`;
			switch (d.status) {
				case 'untagged':
					return `${prefix}: its component was not tagged by makoo(). Export it from a .vue/.tsx/.jsx file, or set "adapter" explicitly.`;
				case 'ambiguous':
					return `${prefix}: "${d.file}" imports both ${d.frameworks.join(' and ')}. Set "adapter" explicitly.`;
				case 'unsupported':
					return `${prefix}: "${d.file}" is a ${d.framework} component and Makoo has no ${d.framework} adapter. Set "adapter" to a ${d.framework} adapter.`;
				case 'not-installed':
					return `${prefix}: "${d.file}" is a ${d.framework} component but ${d.package} is not installed. Install it or set "adapter" explicitly.`;
			}
		}
	},
	MAKOO_CALL_OUTSIDE_MATCH: {
		category: 'configuration',
		message: (d: { call: 'bind' | 'mount' }) =>
			`${d.call}() must be called synchronously inside a match callback`
	},
	MAKOO_CALL_OUTSIDE_SETUP: {
		category: 'configuration',
		message: (d: { call: 'bind' | 'launch' | 'match' | 'mount' | 'onCleanup' }) =>
			`${d.call}() must be called synchronously inside a setup`
	},
	MAKOO_DECLARATION_INVALID: {
		category: 'configuration',
		message: (d: { reason: string }) => d.reason
	},
	MAKOO_INJECTION_NAME_CONFLICT: {
		category: 'configuration',
		message: (d: { name: string; at?: string }) =>
			`Injection name "${d.name}" is already occupied${d.at === undefined ? '' : ` (${d.at})`}`
	},
	MAKOO_STATE_NODE_ALREADY_BOUND: {
		category: 'configuration',
		message: (d: { name: string }) => `State node "${d.name}" is already bound`
	},

	// control：当前状态下不允许的调用，抛出
	MAKOO_ATTACHED_LISTENER_NOT_FOUND: {
		category: 'control',
		message: (d: { name: string; listener: string }) =>
			`Unknown attached listener "${d.listener}" in "${d.name}"`
	},
	MAKOO_CALL_INSIDE_SCOPE_CALLBACK: {
		category: 'control',
		message: (d: { call: 'start' | 'stop' | 'remove' | 'dispose' }) =>
			`${d.call}() cannot be called inside a mount, unmount, or cleanup`
	},
	MAKOO_INJECTION_NOT_FOUND: {
		category: 'control',
		message: (d: { name: string }) => `Unknown injection "${d.name}"`
	},
	MAKOO_INJECTION_REMOVED: {
		category: 'control',
		message: (d: { name: string }) => `Injection "${d.name}" was removed`
	},
	MAKOO_INSTANCE_DISPOSED: {
		category: 'control',
		message: () => 'Core instance is disposed'
	},

	// execution：执行失败，写入注入的 lastError（Child 写入自己的 lastError 并发 diagnostic，
	// 组的 lastError 不变）
	MAKOO_ATTACHED_LISTENER_FAILED: {
		category: 'execution',
		message: (d: { name: string; listener: string }) =>
			`"${d.name}" stopped because listener "${d.listener}" failed`
	},
	MAKOO_LISTENER_BIND_FAILED: {
		category: 'execution',
		message: (d: { name: string }) => `Failed to bind listener "${d.name}"`
	},
	MAKOO_MOUNT_FAILED: {
		category: 'execution',
		message: (d: { name: string }) => `Failed to mount "${d.name}"`
	},
	MAKOO_TARGET_DETACHED: {
		category: 'execution',
		message: (d: { name: string; selector: string }) =>
			`Target "${d.selector}" of "${d.name}" disconnected`
	},
	MAKOO_TARGET_WAIT_TIMEOUT: {
		category: 'execution',
		message: (d: { name: string; selector: string; timeout: number; lockedSkipped?: number }) =>
			`Timed out waiting for target "${d.selector}" of "${d.name}"` +
			(d.lockedSkipped
				? ` (${d.lockedSkipped} matching element${d.lockedSkipped === 1 ? '' : 's'} skipped: locked after a failed cleanup)`
				: '')
	},

	// cleanup：清理失败，写入 lastError 或聚合
	MAKOO_CONTAINER_REMOVE_FAILED: {
		category: 'cleanup',
		message: (d: { name: string }) => `Failed to remove container of "${d.name}"`
	},
	MAKOO_INJECTION_CLEANUP_FAILED: {
		category: 'cleanup',
		aggregate: true,
		message: (d: { name: string }) => `Cleanup failed for "${d.name}"`
	},
	MAKOO_INSTANCE_CLEANUP_FAILED: {
		category: 'cleanup',
		aggregate: true,
		message: () => 'Failed to dispose core'
	},
	MAKOO_LISTENER_UNBIND_FAILED: {
		category: 'cleanup',
		message: (d: { name: string }) => `Failed to unbind listener "${d.name}"`
	},
	MAKOO_MOUNT_CLEANUP_FAILED: {
		category: 'cleanup',
		aggregate: true,
		message: (d: { name: string }) => `Cleanup after mount of "${d.name}" failed`
	},
	MAKOO_UNMOUNT_FAILED: {
		category: 'cleanup',
		message: (d: { name: string; timeout?: number }) =>
			`Failed to unmount "${d.name}"` +
			(d.timeout === undefined ? '' : ` (not settled within ${d.timeout} ms)`)
	},

	// callback：订阅者、观察者、事件处理函数错误，只发 diagnostic
	MAKOO_INSTANCE_OBSERVER_FAILED: {
		category: 'callback',
		message: () => 'Instance observe handler failed'
	},
	MAKOO_LISTENER_CALLBACK_FAILED: {
		category: 'callback',
		message: (d: { name: string }) => `Callback of listener "${d.name}" failed`
	},
	MAKOO_STATE_SUBSCRIBER_FAILED: {
		category: 'callback',
		message: (d: { owner: string }) => `State subscriber of ${d.owner} failed`
	}
} satisfies MakooErrorTable;

/** The core error table: each code's category and message defined exactly once. */
export const coreErrors = defineMakooErrors(coreErrorTable);

export type CoreErrorCode = Extract<keyof typeof coreErrorTable, string>;

/** A `MakooError` narrowed by core code; `details` follows the code. */
export type CoreError<C extends CoreErrorCode = CoreErrorCode> = MakooErrorsFor<
	typeof coreErrorTable,
	C
>;
