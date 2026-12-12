import { coreErrors } from '../error/coreErrors';
import type { MakooError } from '../error/MakooError';
import type { Appearance } from './match';
import type { DOMObserver } from './observer';
import { createStateTree, type StateTree } from './stateNode';

/** Fields every injection object shares; a kind's `expose` adds the rest. */
export type BaseInjection = {
	readonly kind: string;
	readonly name: string;
	readonly status: InjectionStatus;
	readonly lastError: MakooError | undefined;
	start(): void;
	stop(): void;
	remove(): void;
	subscribe(fn: () => void): () => void;
};

/** Injection-lifetime capabilities handed to `create`: valid from registration until `remove`. */
export type InjectionContext = {
	stateNode: StateTree['stateNode'];
};

/** The instance-level machinery the injection delegates to (built per Core Instance). */
export type InjectionHost = {
	// Operations and flush bookkeeping (provided by `createOperationContext`)
	/**
	 * Queues a function for flush time — it runs inside its own operation (deferred starts);
	 * returning `false` keeps it queued for a later flush.
	 */
	defer(fn: () => boolean): void;
	/** Marks an injection as possibly changed; recomputed once at flush via its registered delivery function. */
	dirty(injection: BaseInjection): void;
	operation<T>(run: () => T): T;
	/** Marks an injection removed until it settles, then unregisters it and emits `injection-removed`. */
	removed(injection: BaseInjection): void;
	/** Registers an injection and its deliver function; flush notifies in registration order. */
	track(injection: BaseInjection, deliver: () => void): void;

	// Instance services
	/** Throws `MAKOO_INSTANCE_DISPOSED` when the instance is closed; guards every launch (start and deferred start). */
	assertOpen(): void;
	readonly scopeCallbacks: { depth: number };
	/** Throws `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` while any scope callback of this instance (setup, cleanup, seal reporting) is on the stack. */
	assertOutsideScopeCallback(call: 'start' | 'stop' | 'remove' | 'dispose'): void;
	diagnostic(error: MakooError, name?: string, child?: string): void;
	getLocks(key: string | readonly string[]): LockView;
	/** Mounts a component into the target Appearance with the adapter from its declaration. */
	mount(target: MountTarget, declaration: MountDeclaration): void;
	readonly observer: DOMObserver;
};

/**
 * What a new injection type provides: its name, the active word used while running, a
 * batch-time `resolve`, and a `create` that returns the kind's fields and per-round setup.
 * The framework owns commands, status derivation, notifications, locks and scopes.
 */
export type InjectionKind<Declaration, Injection extends BaseInjection> = {
	// Identity
	readonly active: 'mounted' | 'bound' | 'collecting';
	readonly kind: string;

	// Lifecycle
	resolve(declaration: Declaration): Declaration;
	create(resolved: Declaration, injectionContext: InjectionContext): KindContribution<Injection>;
};

export type InjectionStatus =
	| 'bound'
	| 'collecting'
	| 'failed'
	| 'idle'
	| 'mounted'
	| 'stopping'
	| 'waiting';

/** What a kind hands the framework for one injection: its public fields and its per-round setup. */
export type KindContribution<Injection extends BaseInjection> = {
	expose: Omit<Injection, keyof BaseInjection>;
	setup(setupContext: SetupContext): void;
};

export type LockView = {
	isLocked(element: Element): boolean;
	lock(element: Element): void;
};

export type MountDeclaration = {
	readonly adapter: unknown;
	readonly component: unknown;
	readonly props?: unknown;
};

export type MountTarget = {
	readonly appearance: Appearance;
	/**
	 * The public object of the injection or Child Injection this mount belongs to, handed through
	 * to the adapter unread.
	 */
	readonly injection: object;
	readonly name: string;
};

export type OperationContext = Pick<
	InjectionHost,
	'defer' | 'dirty' | 'operation' | 'removed' | 'track'
> & {
	isRemoved(injection: BaseInjection): boolean;
};

/** One setup round's capabilities; `match`, `mount` and `onCleanup` act on the current scope. */
export type SetupContext = {
	diagnostic(error: MakooError): void;
	match(
		mode: 'first',
		selector: string,
		declaration: { readonly reinject?: boolean; readonly timeout?: number },
		appearanceSetup: (element: Element) => void
	): void;
	match(mode: 'all', selector: string, appearanceSetup: (element: Element) => void): void;
	mount(declaration: MountDeclaration): void;
	onCleanup(fn: () => void): void;
};

export function createInjection<Injection extends BaseInjection, Declaration>(
	resolved: Declaration,
	injectionkind: InjectionKind<Declaration, Injection>,
	name: string,
	host: InjectionHost
): Injection {
	let hasDeferredStart = false;
	let removed = false;

	const tree = createStateTree({
		active: injectionkind.active,
		changed: () => host.dirty(injection),
		host,
		name
	});
	const root = tree.root;
	const contribution = injectionkind.create(resolved, { stateNode: tree.stateNode });

	const launch = () => root.run(contribution.setup, injection);
	const flushStart = () => {
		if (!hasDeferredStart) return true;
		// The previous round is still unmounting: start once it settles.
		if (root.isStopping) return false;
		hasDeferredStart = false;
		// A deferred start is dropped only when the injection was removed or is already running.
		if (removed || root.isRunning) return true;
		host.assertOpen();
		launch();
		return true;
	};
	const commands = {
		kind: injectionkind.kind,
		name,
		start() {
			// A disposed instance answers MAKOO_INSTANCE_DISPOSED even for the injections it just removed.
			host.assertOpen();
			host.assertOutsideScopeCallback('start');
			if (removed)
				throw coreErrors.createThrowable('MAKOO_INJECTION_REMOVED', { details: { name } });
			if (root.isStopping) {
				// This injection is still unmounting: start once it settles.
				if (!hasDeferredStart) {
					hasDeferredStart = true;
					host.defer(flushStart);
				}
				return;
			}
			host.operation(() => {
				host.assertOpen();
				if (root.isRunning) return;
				launch();
			});
		},
		stop() {
			host.assertOutsideScopeCallback('stop');
			host.operation(() => {
				// Removed injections are terminal: there is nothing left to stop.
				if (removed) return;
				hasDeferredStart = false;
				if (root.scope?.outcome !== undefined) {
					// Consume the settled outcome: failed → idle, lastError is kept.
					root.consume();
					host.dirty(injection);
					return;
				}
				// Live: end it now. While stopping, the in-flight end delivers its outcome through ended.
				root.scope?.stop();
			});
		},
		remove() {
			host.assertOutsideScopeCallback('remove');
			host.operation(() => {
				if (removed) return;
				removed = true;
				hasDeferredStart = false;
				// Settled: consume it like stop(). Live: end it now. Mid-teardown: stop() is a
				// no-op and the in-flight end settles the outcome; removal never waits for it.
				if (root.scope?.outcome !== undefined) {
					root.consume();
					host.dirty(injection);
				} else root.scope?.stop();
				host.removed(injection);
			});
		}
	};
	// Copy by descriptor so getters in `expose` (e.g. a live list) stay live
	const injection = root.flatten(commands, contribution.expose) as unknown as Injection;
	host.track(injection, tree.deliver);
	return injection;
}

/**
 * The instance operation machinery: every command/mutation/timer enters through
 * `operation`, and only the outermost one flushes — deferred starts first, then
 * settled removals, then merged notifications in registration order.
 */
export function createOperationContext(
	onRemoved: (injection: BaseInjection) => void,
	onFlushed: () => void
): OperationContext {
	// Ready work runs at the outermost operation: starts, settled removals, then notifications.
	const deferredTasks: (() => boolean)[] = [];
	const dirtyInjections = new Set<BaseInjection>();
	let isFlushing = false;
	let operationDepth = 0;
	const removedInjections = new Set<BaseInjection>();
	const tracked = new Map<BaseInjection, () => void>();

	const context = {
		defer(fn: () => boolean) {
			// Pending work runs one by one in flush phase ①, each inside its own operation.
			deferredTasks.push(fn);
		},
		dirty(injection: BaseInjection) {
			// This injection may have changed: re-derive and notify in phase ③, in registration order.
			dirtyInjections.add(injection);
			flush();
		},
		operation<T>(run: () => T): T {
			operationDepth++;
			try {
				return run();
			} finally {
				operationDepth--;
				flush();
			}
		},
		removed(injection: BaseInjection) {
			// Handled in flush phase ② once it settles.
			removedInjections.add(injection);
		},
		track(injection: BaseInjection, deliver: () => void) {
			// Retain registration order for notification delivery.
			tracked.set(injection, deliver);
		},
		isRemoved(injection: BaseInjection) {
			return removedInjections.has(injection);
		}
	};

	function flush() {
		if (operationDepth > 0 || isFlushing) return;
		isFlushing = true;
		try {
			// Flush runs at depth 0: subscriber calls are new outermost operations; isFlushing
			// blocks nested flushes.
			// Tasks kept for a later flush do not keep this loop going; only newly queued ones do.
			let currentTasksLen = 0;
			while (
				deferredTasks.length > currentTasksLen ||
				[...removedInjections].some((injection) => injection.status !== 'stopping') ||
				dirtyInjections.size
			) {
				// Flush phase ①: deferred starts run inside their own operations; kept ones stay in order.
				for (let index = 0; index < deferredTasks.length; ) {
					if (context.operation(deferredTasks[index])) deferredTasks.splice(index, 1);
					else index++;
				}
				currentTasksLen = deferredTasks.length;
				// Flush phase ②: notify only settled removals; they stay tracked through phase ③.
				const unregistered: BaseInjection[] = [];
				for (const injection of removedInjections) {
					if (injection.status === 'stopping') continue;
					removedInjections.delete(injection);
					unregistered.push(injection);
					onRemoved(injection);
				}
				// Flush phase ③: notify in registration order, including injections removed this round.
				for (const [injection, deliver] of tracked) {
					if (dirtyInjections.delete(injection)) deliver();
				}
				for (const injection of unregistered) tracked.delete(injection);
				// Marks added mid-delivery survive to the next loop round while their injection is
				// still tracked; only marks of untracked injections are dropped.
				for (const injection of dirtyInjections) {
					if (!tracked.has(injection)) dirtyInjections.delete(injection);
				}
			}
			if (removedInjections.size === 0) onFlushed();
		} finally {
			isFlushing = false;
		}
	}

	return context;
}
