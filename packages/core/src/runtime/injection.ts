import type { MountAdapter } from '../adapter/types';
import { coreErrors } from '../error/coreErrors';
import type { MakooError } from '../error/MakooError';
import type { ListenerInjection } from '../injections/listen';
import type { DOMObserver } from './observer';
import { createScope, type Scope, type ScopeOutcome } from './scope';

/** Fields every injection object shares; a kind's `extend` adds the rest. */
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

/** Facts a kind exposes for status derivation (and, later, public reads). */
export type InjectionExpose = {
	// Status facts
	live?(): boolean;
	deliver?(): void;

	// Public reads
	children?(): readonly unknown[];
};

/** The instance-level machinery the injection delegates to (built per Core Instance). */
export type InjectionHost = {
	// Operations and flush bookkeeping (provided by `createOperationContext`)
	/** Queues a function for flush time — it runs inside its own operation (deferred starts). */
	defer(fn: () => void): void;
	/** Marks an injection as possibly changed; recomputed once at flush via its registered delivery function. */
	dirty(injection: BaseInjection): void;
	operation<T>(run: () => T): T;
	/** Queues a removed injection for registry removal at flush (`injection-removed`). */
	removed(injection: BaseInjection): void;
	/** Registers an injection and its deliver function; flush notifies in registration order. */
	track(injection: BaseInjection, deliver: () => void): void;

	// Instance services
	/** Throws `MAKOO_INSTANCE_DISPOSED` when the instance is closed; guards every launch (start and deferred start). */
	assertOpen(): void;
	adapter(name: string): MountAdapter;
	diagnostic(error: MakooError, name?: string, child?: string): void;
	listener(name: string): ListenerInjection;
	getLocks(key: string | readonly string[]): LockView;
	readonly observer: DOMObserver;
};

/**
 * What a new injection type provides: its name, the active word used while running, and
 * a setup that registers lifecycle work on the given scope. The injection owns commands,
 * status derivation and notifications — kinds never write status themselves.
 */
export type InjectionKind<Declaration, Injection extends BaseInjection, Resolved = Declaration> = {
	// Identity
	readonly active: 'mounted' | 'bound' | 'collecting';
	readonly kind: string;

	// Lifecycle
	resolve(declaration: Declaration, getAdapter: (name: string) => MountAdapter): Resolved;
	/** Adds kind-specific fields to the shared public injection. */
	extend(resolved: Resolved): Omit<Injection, keyof BaseInjection>;
	setup(scope: Scope, resolved: Resolved, context: SetupContext, injection: Injection): void;
};

export type InjectionStatus = 'bound' | 'collecting' | 'failed' | 'idle' | 'mounted' | 'waiting';

export type LockView = {
	isLocked(element: Element): boolean;
	lock(element: Element): void;
};

export type OperationContext = Pick<
	InjectionHost,
	'defer' | 'dirty' | 'operation' | 'removed' | 'track'
> & {
	isRemoved(injection: BaseInjection): boolean;
};

/** Instance machinery provided to setup, bound to one injection. */
export type SetupContext = {
	// Reporting
	changed(): void;
	diagnostic(error: MakooError, child?: string): void;
	expose(patch: InjectionExpose): void;

	// Residue locks
	isLocked(element: Element): boolean;
	lock(element: Element): void;
	getLocks(subKey: string): LockView;

	// Instance machinery
	adapter(name: string): MountAdapter;
	listener(name: string): ListenerInjection;
	readonly observer: DOMObserver;
	operation<T>(run: () => T): T;
};

type StateSnapshot = {
	readonly status: InjectionStatus;
	readonly lastError: MakooError | undefined;
};

export type StateNotifier = {
	subscribe(fn: () => void): () => void;
	/** Notifies subscribers if the snapshot changed since the last delivery. */
	deliver(diagnostic: (error: MakooError) => void): void;
};

export function createStateNotifier(
	owner: string,
	getSnapshot: () => StateSnapshot
): StateNotifier {
	const subscribers = new Set<() => void>();
	let lastDelivered: StateSnapshot = { status: 'idle', lastError: undefined };

	return {
		subscribe(fn) {
			subscribers.add(fn);
			return () => subscribers.delete(fn);
		},
		deliver(diagnostic) {
			const snapshot = getSnapshot();
			if (
				lastDelivered.status === snapshot.status &&
				lastDelivered.lastError === snapshot.lastError
			)
				return;
			lastDelivered = snapshot;
			for (const fn of [...subscribers]) {
				try {
					fn();
				} catch (cause) {
					const error = coreErrors.create(
						'MAKOO_STATE_SUBSCRIBER_FAILED',
						{ owner },
						{ cause }
					);
					console.error(error);
					diagnostic(error);
				}
			}
		}
	};
}

export function createInjection<Injection extends BaseInjection, Resolved>(
	resolved: Resolved,
	injectionkind: InjectionKind<unknown, Injection, Resolved>,
	name: string,
	host: InjectionHost
): Injection {
	let hasDeferredStart = false;
	const kindFacts: InjectionExpose = {};
	let lastError: MakooError | undefined;
	let removed = false;
	let rootScope: Scope | undefined;

	const hasScopeErrors = (outcome: ScopeOutcome | undefined) =>
		outcome !== undefined && (outcome.error !== undefined || outcome.cleanupErrors.length > 0);
	// Per-injection busy flag: only this injection's scope tree running setup or teardown counts; calls across injections are never deferred
	const isTransitioning = () => rootScope?.isTransitioning ?? false;

	// auto State derivation
	const deriveStatus = (): InjectionStatus => {
		if (rootScope && !rootScope.isEnded) {
			if (injectionkind.active === 'collecting') return 'collecting';
			return kindFacts.live?.() ? injectionkind.active : 'waiting';
		}
		return hasScopeErrors(rootScope?.outcome) ? 'failed' : 'idle';
	};
	const notifier = createStateNotifier(`"${name}"`, () => ({
		status: deriveStatus(),
		lastError
	}));

	const launch = () => {
		// this round clear the lastError
		lastError = undefined;
		// create root scope
		rootScope = createScope({
			setup: (s) => {
				// Assign the root scope before running setup so stop()/remove() called inside setup can reach it
				rootScope = s;
				injectionkind.setup(s, resolved, context, injection);
			},
			ended: (outcome) => {
				if (hasScopeErrors(outcome)) {
					// The execution failure that triggered teardown comes first, cleanup errors follow
					lastError = outcome.cleanupErrors.length
						? coreErrors.createRecorded(
								'MAKOO_INJECTION_CLEANUP_FAILED',
								{ name },
								{
									errors: [outcome.error, ...outcome.cleanupErrors].filter(
										(e) => e !== undefined
									)
								}
							)
						: (outcome.error as MakooError);
					console.error(lastError);
				}
				// The injection status has changed; awaiting re-derivation later.
				host.dirty(injection);
			},
			// Setup stopped itself and then threw: the outcome stays "stopped", the error only goes to console (diagnostic is left to ticket 09)
			errorHandles: { uncaughtSetup: (cause) => console.error(cause) }
		});
		host.dirty(injection);
	};
	const deliver = () => {
		notifier.deliver((error) => host.diagnostic(error, name));
		kindFacts.deliver?.();
	};
	const flushStart = () => {
		if (!hasDeferredStart) return;
		hasDeferredStart = false;
		// A deferred start is dropped when the run ended with errors: status stays failed until start() is called again
		if (removed || (rootScope && !rootScope.isEnded) || hasScopeErrors(rootScope?.outcome))
			return;
		host.assertOpen();
		launch();
	};
	const base: BaseInjection = {
		kind: injectionkind.kind,
		name,
		get status() {
			return deriveStatus();
		},
		get lastError() {
			return lastError;
		},
		start() {
			// A disposed instance answers DISPOSED even for the injections it just removed.
			host.assertOpen();
			if (removed) throw coreErrors.createThrowable('MAKOO_INJECTION_REMOVED', { name });
			if (isTransitioning()) {
				// This injection is mid setup/teardown: only set the flag, the start runs at flush time
				if (!hasDeferredStart) {
					hasDeferredStart = true;
					host.defer(flushStart);
				}
				return;
			}
			host.operation(() => {
				host.assertOpen();
				if (rootScope && !rootScope.isEnded) return;
				launch();
			});
		},
		stop() {
			host.operation(() => {
				hasDeferredStart = false;
				if (rootScope?.outcome !== undefined) {
					// Consume the settled outcome: failed → idle, lastError is kept.
					rootScope = undefined;
					host.dirty(injection);
					return;
				}
				// Mid-teardown (isEnded without outcome): a no-op — the in-flight end
				// delivers its outcome, including any cleanup failure, through ended.
				rootScope?.stop();
			});
		},
		remove() {
			host.operation(() => {
				if (removed) return;
				removed = true;
				hasDeferredStart = false;
				// Settled: consume it like stop(). Live: end it now. Mid-teardown: stop() is a
				// no-op and the in-flight end settles the outcome; removal never waits for it.
				if (rootScope?.outcome !== undefined) rootScope = undefined;
				else rootScope?.stop();
				host.removed(injection);
			});
		},
		subscribe: notifier.subscribe
	};
	const injection = Object.freeze(
		Object.assign(base, injectionkind.extend(resolved))
	) as Injection;
	host.track(injection, deliver);
	const residueLocks = host.getLocks(name);
	const context: SetupContext = {
		changed: () => host.dirty(injection),
		diagnostic: (error, child) => host.diagnostic(error, name, child),
		expose: (patch) => Object.assign(kindFacts, patch),

		isLocked: residueLocks.isLocked,
		lock: residueLocks.lock,
		getLocks: (subKey) => host.getLocks([name, subKey]),

		adapter: host.adapter,
		listener: host.listener,
		observer: host.observer,
		operation: host.operation
	};
	return injection;
}

/**
 * The instance operation machinery: every command/mutation/timer enters through
 * `operation`, and only the outermost one flushes — deferred starts first, then
 * removals, then merged notifications in registration order.
 */
export function createOperationContext(
	onRemoved: (injection: BaseInjection) => void
): OperationContext {
	// Three pending queues are drained at the outermost operation: starts, removals, then notifications.
	const deferredTasks: (() => void)[] = [];
	const dirtyInjections = new Set<BaseInjection>();
	let isFlushing = false;
	let operationDepth = 0;
	const removedInjections = new Set<BaseInjection>();
	const tracked = new Map<BaseInjection, () => void>();

	const context = {
		defer(fn: () => void) {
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
			// This injection was removed: unregister it in flush phase ② and emit injection-removed.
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
			// Flush runs at depth 0: subscriber commands are new outermost operations; isFlushing blocks nested flushes.
			while (deferredTasks.length || removedInjections.size || dirtyInjections.size) {
				// Flush phase ①: deferred starts run inside their own operations.
				while (deferredTasks.length) context.operation(deferredTasks.shift() as () => void);
				// Flush phase ②: notify the instance of removals; they stay tracked until notified below.
				const unregistered: BaseInjection[] = [];
				for (const injection of removedInjections) {
					removedInjections.delete(injection);
					unregistered.push(injection);
					onRemoved(injection);
				}
				// Flush phase ③: notify in registration order, including injections removed this round.
				for (const [injection, deliver] of tracked) {
					if (dirtyInjections.delete(injection)) deliver();
				}
				for (const injection of unregistered) tracked.delete(injection);
				dirtyInjections.clear();
			}
		} finally {
			isFlushing = false;
		}
	}

	return context;
}
