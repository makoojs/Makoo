/**
 * The lifecycle ownership tree. Every resource registers on a scope. Setup is the first start
 * step, followed by registered start steps in order. Each runs inside the operation, with its
 * synchronous part counted and returned Promises awaited before the next. A throw or rejection
 * fails the scope, and steps left when it ends are skipped. The tree owns the operation and
 * callback for phase changes, including start completion. Stopping a scope ends its child scopes
 * first and waits for them all to seal, waits for an unfinished start to settle, then awaits its
 * own cleanups in reverse registration order, then seals. Ending is always asynchronous: a scope
 * seals no earlier than the next microtask.
 * Supervision is a spawn-time option: under `escalate` a child's failure or cleanup
 * errors end a live parent; under `isolate` a child's own end leaves a live parent running.
 * When a parent ends, cleanup errors from its child scopes join its outcome under either policy.
 */
import { startScope } from './start';
import { endScope } from './teardown';

export type ScopeStep = () => void | Promise<void>;

type ScopePhase =
	| { readonly kind: 'live' }
	| { readonly kind: 'ending'; reason: ScopeOutcome['reason']; error: unknown }
	| { readonly kind: 'sealed'; readonly outcome: ScopeOutcome };

/** Start-step state driven by `startScope` (steps are appended by `onStart`; `teardown` reads `finished` and `settled`). */
type ScopeStart = {
	readonly steps: ScopeStep[];
	finished: boolean;
	/** The Promise of `startScope`; teardown awaits it only when `finished` is false. */
	settled: Promise<void> | undefined;
};

/** Teardown state driven by `endScope`/`tearDown` (cleanups are appended by `onCleanup`). */
type ScopeTeardown = {
	readonly cleanups: ScopeStep[];
	readonly cleanupErrors: unknown[];
	/** The Promise of tearDown. */
	settled: Promise<void> | undefined;

	readonly supervision: 'escalate' | 'isolate';
	readonly errorHandles: ScopeErrorHandles;
	readonly ended: ((outcome: ScopeOutcome) => void) | undefined;
};

export type ScopeNode = Scope & {
	// Tree structure
	tree: ScopeTree;
	parent: ScopeNode | undefined;
	childScopes: Set<ScopeNode>;

	// Lifecycle
	phase: ScopePhase;
	start: ScopeStart;
	teardown: ScopeTeardown;
};

/** Shared by every scope in one tree; these instance-level services come from its owner. */
type ScopeTree = {
	/** Counts setup and each start step's synchronous part, cleanup invocation, and seal reporting. */
	readonly scopeCallbacks: { depth: number };
	/** Called when a scope starts ending, finishes starting, or seals. */
	readonly changed: () => void;
	/** Runs each start step and teardown callback inside the owner operation. */
	readonly operation: <T>(run: () => T) => T;
};

export type Scope = {
	// Ending
	fail(error: unknown): void;
	stop(): void;

	// Registration
	/** Steps run in registration order after setup (the first step), inside the operation with their synchronous part counted; returned Promises are awaited. Throws and rejections fail the scope, remaining steps are skipped on end, and a step registered after the scope has started never runs. */
	onStart(fn: ScopeStep): void;
	onCleanup(fn: ScopeStep): void;
	/** Merges cleanup errors collected elsewhere into this scope's outcome (used by `mount` for adapter-reported errors). */
	addCleanupErrors(errors: readonly unknown[]): void;
	spawn(options: ScopeOptions): Scope;

	// State
	/** True while the scope is live and every start step has finished. */
	readonly isStarted: boolean;
	readonly isEnded: boolean;
	readonly outcome: ScopeOutcome | undefined;
};

export type ScopeErrorHandles = {
	/** Maps this scope's error when it escalates to the parent; the parent ends with the mapped error. Not called for cleanup-only escalation or under `isolate`. This scope's own outcome keeps the original error. */
	readonly escalateAs?: (error: unknown) => unknown;
};

export type ScopeOptions = {
	// Behavior
	readonly setup: (scope: Scope) => void;
	readonly supervision?: 'escalate' | 'isolate';

	// Callbacks
	readonly ended?: (outcome: ScopeOutcome) => void;
	readonly errorHandles?: ScopeErrorHandles;
};

export type ScopeOutcome = {
	// Why it ended
	readonly error?: unknown;
	readonly reason: 'stopped' | 'failed';

	// Teardown
	readonly cleanupErrors: readonly unknown[];
};

export function hasScopeErrors(outcome: Omit<ScopeOutcome, 'reason'> | undefined): boolean {
	return (
		outcome !== undefined && (outcome.error !== undefined || outcome.cleanupErrors.length > 0)
	);
}

export function createScope(
	options: ScopeOptions & Pick<ScopeTree, 'changed' | 'operation' | 'scopeCallbacks'>
): Scope {
	return createScopeNode(
		{
			changed: options.changed,
			operation: options.operation,
			scopeCallbacks: options.scopeCallbacks
		},
		undefined,
		options
	);
}

function createScopeNode(
	tree: ScopeTree,
	parent: ScopeNode | undefined,
	options: ScopeOptions
): ScopeNode {
	const node: ScopeNode = {
		fail: (error) => void endScope(node, 'failed', error),
		stop: () => void endScope(node, 'stopped', undefined),

		addCleanupErrors(errors) {
			if (node.phase.kind !== 'sealed') node.teardown.cleanupErrors.push(...errors);
		},
		onStart: (fn) => void node.start.steps.push(fn),
		onCleanup(fn) {
			if (node.phase.kind === 'sealed') void fn();
			else node.teardown.cleanups.push(fn);
		},
		spawn: (o) => createScopeNode(tree, node, o),

		get isStarted() {
			return node.phase.kind === 'live' && node.start.finished;
		},
		get isEnded() {
			return node.phase.kind !== 'live';
		},
		get outcome() {
			return node.phase.kind === 'sealed' ? node.phase.outcome : undefined;
		},

		phase: { kind: 'live' },
		start: {
			steps: [
				() => {
					options.setup(node);
				}
			],
			finished: false,
			settled: undefined
		},
		teardown: {
			cleanups: [],
			cleanupErrors: [],
			settled: undefined,
			supervision: options.supervision ?? 'escalate',
			errorHandles: options.errorHandles ?? {},
			ended: options.ended
		},
		childScopes: new Set(),
		parent,
		tree
	};
	if (parent) {
		// A scope spawned on an ended parent is born ended and never runs its setup.
		if (parent.phase.kind !== 'live') {
			node.phase = { kind: 'sealed', outcome: { reason: 'stopped', cleanupErrors: [] } };
			return node;
		}
		parent.childScopes.add(node);
	}
	node.start.settled = startScope(node);
	return node;
}
