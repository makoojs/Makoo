import type { ScopeNode, ScopeOutcome, ScopeStep } from './scope';

export function endScope(
	node: ScopeNode,
	reason: ScopeOutcome['reason'],
	error: unknown
): Promise<void> | undefined {
	if (node.phase.kind === 'live') {
		node.phase = { kind: 'ending', reason, error };
		node.tree.changed();
		node.teardown.settled = tearDown(node);
	} else if (
		node.phase.kind === 'ending' &&
		error !== undefined &&
		node.phase.error === undefined
	) {
		// Already ending and not yet sealed: a later failure upgrades the pending outcome.
		node.phase.reason = 'failed';
		node.phase.error = error;
	}
	return node.teardown.settled;
}

async function tearDown(node: ScopeNode): Promise<void> {
	// Child scopes end in parallel; each removes itself from childScopes when it seals.
	await Promise.all([...node.childScopes].map((child) => endScope(child, 'stopped', undefined)));
	// Teardown can begin inside a start step, before startScope has returned its Promise.
	// A finished start is not awaited: the extra microtask would delay sealing.
	if (!node.start.finished) await node.start.settled;
	// Cleanups registered while teardown is already running (e.g. by another cleanup) join the stack.
	while (node.teardown.cleanups.length > 0) {
		const fn = node.teardown.cleanups.pop() as ScopeStep;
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
		cleanupErrors: [...node.teardown.cleanupErrors]
	};
	node.phase = { kind: 'sealed', outcome };
	node.teardown.ended?.(outcome);
	node.tree.changed();

	const parent = node.parent;
	if (!parent) return;
	parent.childScopes.delete(node);

	const escalates =
		node.teardown.supervision === 'escalate' &&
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
			outcome.error !== undefined && node.teardown.errorHandles.escalateAs
				? node.teardown.errorHandles.escalateAs(outcome.error)
				: outcome.error;
		void endScope(parent, 'failed', escalated);
	}
}
