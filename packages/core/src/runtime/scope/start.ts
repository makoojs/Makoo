import type { ScopeNode, ScopeStep } from './scope';

export async function startScope(node: ScopeNode): Promise<void> {
	const { tree } = node;
	while (node.start.steps.length > 0 && node.phase.kind === 'live') {
		const step = node.start.steps.shift() as ScopeStep;
		try {
			const pending = tree.operation(() => {
				tree.scopeCallbacks.depth++;
				try {
					return step();
				} finally {
					tree.scopeCallbacks.depth--;
				}
			});
			// Only a returned Promise is awaited, so leading synchronous steps finish before creation returns.
			if (pending) await pending;
		} catch (error) {
			tree.operation(() => node.fail(error));
			return;
		}
	}
	tree.operation(() => {
		if (node.phase.kind !== 'live') return;
		node.start.finished = true;
		tree.changed();
	});
}
