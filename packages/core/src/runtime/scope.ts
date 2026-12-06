/**
 * The lifecycle ownership tree. Every resource registers on a scope; stopping a scope
 * ends its child scopes first, then runs its own cleanups in reverse registration order.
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
	tree: { depth: number };

	// Lifecycle state
	phase: ScopePhase;
	/** Whether this scope's own setup frame is still on the stack; outcomes seal only after it exits. */
	isSettingUp: boolean;
	isTearingDown: boolean;
	cleanups: (() => void)[];

	// Options
	ended: ((outcome: ScopeOutcome) => void) | undefined;
	errorHandles: ScopeErrorHandles;
	supervision: 'escalate' | 'isolate';
};

export type Scope = {
	// Ending
	fail(error: unknown): void;
	stop(): void;

	// Registration
	/** Merges cleanup errors collected elsewhere into this scope's outcome (used by `mount` for adapter-reported errors). */
	addCleanupErrors(errors: readonly unknown[]): void;
	onCleanup(fn: () => void): void;
	spawn(options: ScopeOptions): Scope;

	// State
	readonly isEnded: boolean;
	/** Whether any scope in this tree is running setup or teardown right now. */
	readonly isTransitioning: boolean;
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

export function createScope(options: ScopeOptions): Scope {
	return createScopeNode(undefined, options);
}

function runCleanup(node: ScopeNode, fn: () => void): void {
	try {
		fn();
	} catch (cause) {
		node.addCleanupErrors([cause]);
	}
}

function endScope(node: ScopeNode, reason: ScopeOutcome['reason'], error: unknown): void {
	if (node.phase.kind === 'sealed') return;
	if (node.phase.kind === 'ending') {
		// Already ending and not yet sealed: a later failure upgrades the pending outcome.
		if (error !== undefined && node.phase.error === undefined) {
			node.phase.reason = 'failed';
			node.phase.error = error;
		}
		return;
	}
	node.phase = { kind: 'ending', reason, error, cleanupErrors: node.phase.cleanupErrors };
	node.isTearingDown = true;
	node.tree.depth++;
	// Stop the child scopes; each removes itself from childScopes when it seals and reports up.
	for (const child of [...node.childScopes]) {
		endScope(child, 'stopped', undefined);
	}
	// Run this scope's own cleanups in reverse registration order.
	for (const fn of node.cleanups.reverse()) runCleanup(node, fn);
	node.isTearingDown = false;
	// Reporting stays inside the transition window: a start() issued reentrantly from an
	// `ended` chain (diagnostic observers) defers instead of overtaking this settlement.
	seal(node);
	node.tree.depth--;
}

/** Freezes the outcome once setup, teardown, and all child scopes have finished, then reports upward. */
function seal(node: ScopeNode): void {
	if (
		node.phase.kind !== 'ending' ||
		node.isSettingUp ||
		node.isTearingDown ||
		node.childScopes.size > 0
	)
		return;
	const outcome: ScopeOutcome = {
		reason: node.phase.reason,
		error: node.phase.error,
		cleanupErrors: [...node.phase.cleanupErrors]
	};
	node.phase = { kind: 'sealed', outcome };
	node.ended?.(outcome);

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
		endScope(parent, 'failed', escalated);
	}
	seal(parent);
}

function createScopeNode(parent: ScopeNode | undefined, options: ScopeOptions): ScopeNode {
	const tree = parent?.tree ?? { depth: 0 };
	const node: ScopeNode = {
		fail: (error) => endScope(node, 'failed', error),
		stop: () => endScope(node, 'stopped', undefined),

		addCleanupErrors(errors) {
			if (node.phase.kind !== 'sealed') node.phase.cleanupErrors.push(...errors);
		},
		onCleanup(fn) {
			if (node.phase.kind === 'live') node.cleanups.push(fn);
			else if (node.phase.kind === 'ending') runCleanup(node, fn);
			else fn();
		},
		spawn: (o) => createScopeNode(node, o),

		get isEnded() {
			return node.phase.kind !== 'live';
		},
		get isTransitioning() {
			return tree.depth > 0;
		},
		get outcome() {
			return node.phase.kind === 'sealed' ? node.phase.outcome : undefined;
		},

		phase: { kind: 'live', cleanupErrors: [] },
		isSettingUp: true,
		isTearingDown: false,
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
	tree.depth++;
	let thrown: unknown;
	let didThrow = false;
	try {
		options.setup(node);
	} catch (error) {
		thrown = error;
		didThrow = true;
	}
	node.isSettingUp = false;
	if (didThrow) endScope(node, 'failed', thrown);
	seal(node);
	tree.depth--;
	return node;
}
