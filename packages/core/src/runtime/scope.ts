/**
 * The lifecycle ownership tree. Every resource registers on a scope; stopping a scope
 * ends its child scopes first and waits for them all to seal, then awaits its own cleanups
 * one by one in reverse registration order, then seals. Ending is always asynchronous: a
 * scope seals no earlier than the next microtask. Each tree has one owner, which supplies
 * the scope-callback counter, the operation every asynchronous step runs in, and the callback
 * for every phase change.
 * Supervision is a spawn-time option: under `escalate` a child's failure or cleanup
 * errors end a live parent; under `isolate` a child's own end leaves a live parent running.
 * When a parent ends, cleanup errors from its child scopes join its outcome under either policy.
 */
type ScopePhase =
	| { readonly kind: 'live'; readonly cleanupErrors: unknown[] }
	| {
			readonly kind: 'ending';
			reason: ScopeOutcome['reason'];
			error: unknown;
			readonly cleanupErrors: unknown[];
	  }
	| { readonly kind: 'sealed'; readonly outcome: ScopeOutcome };

type ScopeNode = Scope & {
	// Tree structure
	childScopes: Set<ScopeNode>;
	parent: ScopeNode | undefined;
	tree: ScopeTree;

	// Lifecycle state
	phase: ScopePhase;
	/** Settles when this scope seals; set when it starts ending. */
	settled: Promise<void> | undefined;
	cleanups: (() => void | Promise<void>)[];

	// Options
	ended: ((outcome: ScopeOutcome) => void) | undefined;
	errorHandles: ScopeErrorHandles;
	supervision: 'escalate' | 'isolate';
};

/** Shared by every scope in one tree; these instance-level services come from its owner. */
type ScopeTree = {
	/** Counts scope callbacks on the stack across the owner's whole instance: setup, each cleanup's synchronous part, seal reporting. */
	readonly scopeCallbacks: { depth: number };
	/** Called whenever a scope in this tree starts ending or seals. */
	readonly changed: () => void;
	/** Runs every step after an await (each cleanup, then the seal), like any other entry into the owner. */
	readonly operation: <T>(run: () => T) => T;
};

export type Scope = {
	// Ending
	fail(error: unknown): void;
	stop(): void;

	// Registration
	/** Merges cleanup errors collected elsewhere into this scope's outcome (used by `mount` for adapter-reported errors). */
	addCleanupErrors(errors: readonly unknown[]): void;
	onCleanup(fn: () => void | Promise<void>): void;
	spawn(options: ScopeOptions): Scope;

	// State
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
			if (node.phase.kind !== 'sealed') node.phase.cleanupErrors.push(...errors);
		},
		onCleanup(fn) {
			if (node.phase.kind === 'sealed') void fn();
			else node.cleanups.push(fn);
		},
		spawn: (o) => createScopeNode(tree, node, o),

		get isEnded() {
			return node.phase.kind !== 'live';
		},
		get outcome() {
			return node.phase.kind === 'sealed' ? node.phase.outcome : undefined;
		},

		phase: { kind: 'live', cleanupErrors: [] },
		settled: undefined,
		childScopes: new Set(),
		parent,
		tree,
		cleanups: [],

		ended: options.ended,
		errorHandles: options.errorHandles ?? {},
		supervision: options.supervision ?? 'escalate'
	};
	if (parent) {
		// A scope spawned on an ended parent is born ended and never runs its setup.
		if (parent.phase.kind !== 'live') {
			node.phase = { kind: 'sealed', outcome: { reason: 'stopped', cleanupErrors: [] } };
			return node;
		}
		parent.childScopes.add(node);
	}
	tree.scopeCallbacks.depth++;
	try {
		options.setup(node);
	} catch (error) {
		void endScope(node, 'failed', error);
	} finally {
		tree.scopeCallbacks.depth--;
	}
	return node;
}

function endScope(
	node: ScopeNode,
	reason: ScopeOutcome['reason'],
	error: unknown
): Promise<void> | undefined {
	if (node.phase.kind === 'live') {
		node.phase = { kind: 'ending', reason, error, cleanupErrors: node.phase.cleanupErrors };
		node.tree.changed();
		node.settled = tearDown(node);
	} else if (
		node.phase.kind === 'ending' &&
		error !== undefined &&
		node.phase.error === undefined
	) {
		// Already ending and not yet sealed: a later failure upgrades the pending outcome.
		node.phase.reason = 'failed';
		node.phase.error = error;
	}
	return node.settled;
}

async function tearDown(node: ScopeNode): Promise<void> {
	// Child scopes end in parallel; each removes itself from childScopes when it seals.
	await Promise.all([...node.childScopes].map((child) => endScope(child, 'stopped', undefined)));
	// Cleanups registered after ending began (e.g. by a setup still on the stack) join the queue.
	while (node.cleanups.length > 0) {
		const fn = node.cleanups.pop() as () => void | Promise<void>;
		try {
			await node.tree.operation(() => {
				node.tree.scopeCallbacks.depth++;
				try {
					return fn();
				} finally {
					node.tree.scopeCallbacks.depth--;
				}
			});
		} catch (cause) {
			node.addCleanupErrors([cause]);
		}
	}
	node.tree.operation(() => {
		// Seal reporting is a scope callback; the counter is lowered before the operation flushes.
		node.tree.scopeCallbacks.depth++;
		try {
			seal(node);
		} finally {
			node.tree.scopeCallbacks.depth--;
		}
	});
}

/** Freezes the outcome once teardown has finished, then reports upward. */
function seal(node: ScopeNode): void {
	if (node.phase.kind !== 'ending') return;
	const outcome: ScopeOutcome = {
		reason: node.phase.reason,
		error: node.phase.error,
		cleanupErrors: [...node.phase.cleanupErrors]
	};
	node.phase = { kind: 'sealed', outcome };
	node.ended?.(outcome);
	node.tree.changed();

	const parent = node.parent;
	if (!parent) return;
	parent.childScopes.delete(node);

	const escalates =
		node.supervision === 'escalate' &&
		(outcome.error !== undefined || outcome.cleanupErrors.length > 0);
	if (parent.phase.kind === 'ending' || (parent.phase.kind === 'live' && escalates)) {
		parent.addCleanupErrors(outcome.cleanupErrors);
	}
	if (
		escalates &&
		(parent.phase.kind === 'live' ||
			(parent.phase.kind === 'ending' &&
				outcome.error !== undefined &&
				parent.phase.error === undefined))
	) {
		const escalated =
			outcome.error !== undefined && node.errorHandles.escalateAs
				? node.errorHandles.escalateAs(outcome.error)
				: outcome.error;
		void endScope(parent, 'failed', escalated);
	}
}
