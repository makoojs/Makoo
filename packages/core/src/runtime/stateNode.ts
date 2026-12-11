import { coreErrors } from '../error/coreErrors';
import type { MakooError } from '../error/MakooError';
import type { InjectionHost, InjectionStatus, MountDeclaration, SetupContext } from './injection';
import { type Appearance, type MatchHandle, match } from './match';
import { createScope, type Scope, type ScopeOutcome } from './scope';

/** The top-level injection's unit: it owns the root scope that `start` and `stop` drive. */
export type RootStateNode = {
	readonly hasErrors: boolean;
	readonly isRunning: boolean;
	/** The root scope has started ending but has not sealed yet. */
	readonly isStopping: boolean;
	readonly isTransitioning: boolean;
	readonly scope: Scope | undefined;
	/** Drops a settled root scope: status becomes idle, lastError is kept. */
	consume(): void;
	flatten(...sources: object[]): object;
	run(roundSetup: (setupContext: SetupContext) => void, injection: object): void;
};

/** A state unit: one status / lastError / subscribe triple, derived from the scope it is bound to. */
export type StateNode<Status extends InjectionStatus = InjectionStatus> = {
	readonly name: string;
	readonly view: StateView<Status>;
	/** Binds this unit to the current Appearance and registers `injection` as its public object. */
	bind(injection: object): void;
	/** Copies `fields` by property descriptor, adds this unit's state, and freezes the result. */
	flatten<Fields extends object>(
		fields: Fields & { status?: never; lastError?: never; subscribe?: never }
	): Readonly<Fields> & StateView<Status>;
	/** Runs one round of `roundSetup` in a child scope of the current scope (escalate supervision). */
	launch(
		roundSetup: (setupContext: SetupContext) => void,
		escalateAs: (cause: unknown) => MakooError
	): void;
	stop(): void;
};

/** The state units of one top-level injection: a root unit plus nested units notified after it. */
export type StateTree = {
	readonly root: RootStateNode;
	deliver(): void;
	stateNode<
		Active extends 'mounted' | 'bound',
		Waiting extends 'idle' | 'waiting' = 'waiting'
	>(options: {
		name: string;
		active: Active;
		waiting?: Waiting;
	}): StateNode<Active | Waiting | 'idle' | 'stopping' | 'failed'>;
};

export type StateView<Status> = {
	readonly status: Status;
	readonly lastError: MakooError | undefined;
	subscribe(fn: () => void): () => void;
};

type NodeCore = {
	readonly isRetired: boolean;
	readonly name: string;
	deliver(): void;
	markReady(): void;
	settle(outcome: Omit<ScopeOutcome, 'reason'>, isReported: boolean): void;
};

type NodeSource =
	| { readonly appearance: Appearance; isReady: boolean; readonly kind: 'bound' }
	| { readonly handles: MatchHandle[]; readonly kind: 'launched'; readonly scope: Scope };

type Round = {
	readonly lockKey: readonly string[];
	readonly name: string;
	addHandle(handle: MatchHandle): void;
};

type SetupFrame = {
	readonly bound?: (node: NodeCore) => void;
	injection: object;
	readonly round: Round;
	readonly scope: Scope;
	readonly appearance?: Appearance;
};

type StateNotifier = {
	subscribe(fn: () => void): () => void;
	/** Notifies subscribers if the snapshot changed since the last delivery. */
	deliver(diagnostic: (error: MakooError) => void): void;
};

type StateSnapshot = {
	readonly status: InjectionStatus;
	readonly lastError: MakooError | undefined;
};

export function createStateTree(options: {
	readonly active: 'mounted' | 'bound' | 'collecting';
	readonly changed: () => void;
	readonly host: InjectionHost;
	readonly name: string;
}): StateTree {
	let currentFrame: SetupFrame | undefined;
	const { active, changed, host, name } = options;
	const nodes: NodeCore[] = [];
	const diagnostic = (error: MakooError) => host.diagnostic(error, name);

	const root = (() => {
		let lastError: MakooError | undefined;
		let handles: MatchHandle[] = [];
		let scope: Scope | undefined;
		// `collecting` is one word for both active and waiting
		const derive = (): InjectionStatus =>
			deriveStatus(
				scope,
				() => hasLiveHandle(handles),
				active,
				active === 'collecting' ? active : 'waiting'
			);
		const notifier = createStateNotifier(`"${name}"`, () => ({ status: derive(), lastError }));
		return {
			deliver: () => notifier.deliver(diagnostic),
			node: {
				get hasErrors() {
					return hasScopeErrors(scope?.outcome);
				},
				get isRunning() {
					return scope !== undefined && !scope.isEnded;
				},
				get isStopping() {
					return scope?.isEnded === true && !scope.outcome;
				},
				get isTransitioning() {
					return scope?.isTransitioning ?? false;
				},
				get scope() {
					return scope;
				},
				consume() {
					scope = undefined;
				},
				flatten: (...sources: object[]) =>
					flattenState(sources, derive, () => lastError, notifier),
				run(roundSetup: (setupContext: SetupContext) => void, injection: object) {
					lastError = undefined;
					handles = [];
					const round: Round = {
						lockKey: [name],
						name,
						addHandle: (h) => handles.push(h)
					};
					createScope({
						changed,
						operation: host.operation,
						setup: (rootScope) => {
							// Assign before setup so stop()/remove() called inside setup can reach it.
							// This is the only assignment: reassigning from the createScope return value
							// after setup completes would clobber any round launched reentrantly during setup.
							scope = rootScope;
							const previous = currentFrame;
							currentFrame = { injection, round, scope: rootScope };
							try {
								roundSetup(createSetupContext(round));
							} finally {
								currentFrame = previous;
							}
						},
						ended: (outcome) => {
							if (hasScopeErrors(outcome)) {
								lastError = outcomeError(outcome, name);
								console.error(lastError);
							}
						}
					});
					changed();
				}
			} as RootStateNode
		};
	})();

	function createSetupContext(round: Round): SetupContext {
		const locks = host.getLocks(round.lockKey);
		return {
			diagnostic,
			match(mode: 'first' | 'all', selector: string, ...rest: unknown[]) {
				const frame = currentFrame;
				if (frame?.round !== round)
					throw coreErrors.createThrowable('MAKOO_CALL_OUTSIDE_SETUP', {
						details: { call: 'match' }
					});
				const [declaration, appearanceSetup] = (
					mode === 'first' ? rest : [{}, rest[0]]
				) as [
					{ readonly reinject?: boolean; readonly timeout?: number },
					(element: Element) => void
				];
				const boundNodes = new Map<Element, NodeCore>();
				const handle = match(
					frame.scope,
					selector,
					mode === 'first'
						? { mode, reinject: declaration.reinject, timeout: declaration.timeout }
						: { mode },
					{
						changed,
						ended(element, outcome) {
							const node = boundNodes.get(element);
							if (!node) return;
							boundNodes.delete(element);
							// A unit isolated under `all` that ends on its own is reported; a parent teardown is not
							node.settle(outcome, mode === 'all' && !frame.scope.isEnded);
						},
						isLocked: locks.isLocked,
						lock: locks.lock,
						name: round.name,
						observer: host.observer,
						operation: host.operation
					},
					(appearance) => {
						const previous = currentFrame;
						currentFrame = {
							bound: (node) => boundNodes.set(appearance.element, node),
							injection: frame.injection,
							round,
							scope: appearance.scope,
							appearance
						};
						try {
							appearanceSetup(appearance.element);
						} finally {
							currentFrame = previous;
						}
						boundNodes.get(appearance.element)?.markReady();
					}
				);
				round.addHandle(handle);
			},
			mount(declaration: MountDeclaration) {
				const frame = currentFrame;
				if (frame?.round !== round)
					throw coreErrors.createThrowable('MAKOO_CALL_OUTSIDE_SETUP', {
						details: { call: 'mount' }
					});
				if (!frame.appearance)
					throw coreErrors.createThrowable('MAKOO_CALL_OUTSIDE_MATCH', {
						details: { call: 'mount' }
					});
				host.mount(
					{ appearance: frame.appearance, injection: frame.injection, name: round.name },
					declaration
				);
			},
			onCleanup(fn) {
				if (currentFrame?.round !== round)
					throw coreErrors.createThrowable('MAKOO_CALL_OUTSIDE_SETUP', {
						details: {
							call: 'onCleanup'
						}
					});
				currentFrame.scope.onCleanup(fn);
			}
		} as SetupContext;
	}

	function stateNode(nodeOptions: {
		name: string;
		active: 'mounted' | 'bound';
		waiting?: 'idle' | 'waiting';
	}): StateNode {
		const nodeName = nodeOptions.name;
		const waiting = nodeOptions.waiting ?? 'waiting';
		let lastError: MakooError | undefined;
		let source: NodeSource | undefined;

		const derive = () => {
			const current = source;
			return current?.kind === 'bound'
				? deriveStatus(
						current.appearance.scope,
						() => current.isReady,
						nodeOptions.active,
						waiting
					)
				: deriveStatus(
						current?.scope,
						() => hasLiveHandle(current?.handles ?? []),
						nodeOptions.active,
						waiting
					);
		};
		const notifier = createStateNotifier(`"${nodeName}" in "${name}"`, () => ({
			status: derive(),
			lastError
		}));

		const core: NodeCore = {
			name: nodeName,
			get isRetired() {
				return source?.kind === 'bound' && source.appearance.scope.outcome !== undefined;
			},
			deliver: () => notifier.deliver(diagnostic),
			markReady() {
				if (source?.kind === 'bound') source.isReady = true;
			},
			settle(outcome, isReported) {
				if (!hasScopeErrors(outcome)) return;
				lastError = outcomeError(outcome, nodeName);
				if (!isReported) return;
				console.error(lastError);
				host.diagnostic(lastError, name, nodeName);
			}
		};
		nodes.push(core);

		const node: StateNode = {
			name: nodeName,
			view: flattenState([], derive, () => lastError, notifier),
			bind(injection) {
				const frame = currentFrame;
				if (!frame)
					throw coreErrors.createThrowable('MAKOO_CALL_OUTSIDE_SETUP', {
						details: { call: 'bind' }
					});
				if (!frame.appearance)
					throw coreErrors.createThrowable('MAKOO_CALL_OUTSIDE_MATCH', {
						details: { call: 'bind' }
					});
				if (source?.kind === 'bound')
					throw coreErrors.createThrowable('MAKOO_STATE_NODE_ALREADY_BOUND', {
						details: {
							name: nodeName
						}
					});
				source = { appearance: frame.appearance, isReady: false, kind: 'bound' };
				frame.injection = injection;
				frame.bound?.(core);
			},
			flatten: (fields) => flattenState([fields], derive, () => lastError, notifier),
			launch(roundSetup, escalateAs) {
				const frame = currentFrame;
				if (!frame)
					throw coreErrors.createThrowable('MAKOO_CALL_OUTSIDE_SETUP', {
						details: {
							call: 'launch'
						}
					});
				if (frame.scope.isEnded) return;
				lastError = undefined;
				const handles: MatchHandle[] = [];
				const round: Round = {
					lockKey: [...frame.round.lockKey, nodeName],
					name: nodeName,
					addHandle: (h) => handles.push(h)
				};
				frame.scope.spawn({
					setup: (subScope) => {
						source = { handles, kind: 'launched', scope: subScope };
						const previous = currentFrame;
						currentFrame = { injection: frame.injection, round, scope: subScope };
						try {
							roundSetup(createSetupContext(round));
						} finally {
							currentFrame = previous;
						}
					},
					ended: (outcome) => {
						if (hasScopeErrors(outcome)) lastError = outcomeError(outcome, nodeName);
					},
					errorHandles: { escalateAs }
				});
				changed();
			},
			stop() {
				host.operation(() => {
					if (!source) return;
					if (source.kind === 'bound') source.appearance.scope.stop();
					else source.scope.stop();
				});
			}
		};
		return node;
	}

	return {
		get root() {
			return root.node;
		},
		deliver() {
			root.deliver();
			for (const node of [...nodes]) {
				node.deliver();
				// A bound unit that ended has received its final notification
				if (node.isRetired) nodes.splice(nodes.indexOf(node), 1);
			}
		},
		stateNode: stateNode as StateTree['stateNode']
	};
}

function createStateNotifier(owner: string, getSnapshot: () => StateSnapshot): StateNotifier {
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
					const error = coreErrors.create('MAKOO_STATE_SUBSCRIBER_FAILED', {
						details: { owner },
						cause
					});
					console.error(error);
					diagnostic(error);
				}
			}
		}
	};
}

function deriveStatus<Status extends InjectionStatus>(
	scope: Scope | undefined,
	isLive: () => boolean,
	active: Status,
	waiting: Status
): Status | 'failed' | 'idle' | 'stopping' {
	if (scope && !scope.isEnded) return isLive() ? active : waiting;
	if (scope && !scope.outcome) return 'stopping';
	return hasScopeErrors(scope?.outcome) ? 'failed' : 'idle';
}

function flattenState<Result>(
	sources: readonly object[],
	derive: () => InjectionStatus,
	getLastError: () => MakooError | undefined,
	notifier: StateNotifier
): Result {
	const descriptors: PropertyDescriptorMap = {};
	for (const source of sources) {
		Object.assign(descriptors, Object.getOwnPropertyDescriptors(source));
	}
	descriptors.status = { enumerable: true, get: derive };
	descriptors.lastError = { enumerable: true, get: getLastError };
	descriptors.subscribe = { enumerable: true, value: notifier.subscribe };
	return Object.freeze(Object.defineProperties({}, descriptors)) as Result;
}

function hasLiveHandle(handles: readonly MatchHandle[]): boolean {
	return handles.some((handle) => handle.appearances().length > 0);
}

function hasScopeErrors(outcome: Omit<ScopeOutcome, 'reason'> | undefined): boolean {
	return (
		outcome !== undefined && (outcome.error !== undefined || outcome.cleanupErrors.length > 0)
	);
}

/** The execution error, or a cleanup aggregate with the execution error first. */
function outcomeError(outcome: Omit<ScopeOutcome, 'reason'>, name: string): MakooError {
	return outcome.cleanupErrors.length
		? coreErrors.createRecorded('MAKOO_INJECTION_CLEANUP_FAILED', {
				details: { name },
				errors: [outcome.error, ...outcome.cleanupErrors].filter((e) => e !== undefined)
			})
		: (outcome.error as MakooError);
}
