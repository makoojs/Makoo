import { describe, expect, it, vi } from 'vitest';
import { coreErrors, MakooError } from '../../src';
import { createScope, type ScopeOptions } from '../../src/runtime/scope/scope';

const boom = (label: string) => () => {
	throw new Error(label);
};

const createRootScope = (
	options: Omit<ScopeOptions, 'setup'> = {},
	scopeCallbacks = { depth: 0 }
) =>
	createScope({
		...options,
		changed: () => {},
		scopeCallbacks,
		operation: (run) => run(),
		setup: () => {}
	});

describe('scope', () => {
	describe('stop order and aggregation', () => {
		it('stops child scopes before its own cleanups, which run in reverse order', async () => {
			const order: string[] = [];
			const scope = createRootScope();
			scope.onCleanup(() => {
				order.push('first');
			});
			scope.onCleanup(() => {
				order.push('second');
			});
			const child = scope.spawn({
				setup: (s) =>
					s.onCleanup(() => {
						order.push('child');
					})
			});
			scope.spawn({
				setup: (s) =>
					s.onCleanup(() => {
						order.push('child2');
					})
			});

			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());

			expect(child.isEnded).toBe(true);
			expect(order).toEqual(['child', 'child2', 'second', 'first']);
		});

		it('stops a whole subtree depth-first', async () => {
			const order: string[] = [];
			const scope = createRootScope();
			scope.onCleanup(() => {
				order.push('root');
			});
			scope.spawn({
				setup: (s) => {
					s.onCleanup(() => {
						order.push('child');
					});
					s.spawn({
						setup: (g) =>
							g.onCleanup(() => {
								order.push('grandchild');
							})
					});
				}
			});

			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());

			expect(order).toEqual(['grandchild', 'child', 'root']);
		});

		it('runs every cleanup even when earlier ones throw, and collects the errors', async () => {
			const scope = createRootScope();
			const reached = vi.fn();
			scope.onCleanup(boom('one'));
			scope.onCleanup(reached);
			scope.onCleanup(boom('two'));

			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());

			expect(reached).toHaveBeenCalled();
			expect(scope.outcome).toMatchObject({
				reason: 'stopped',
				cleanupErrors: [
					expect.objectContaining({ message: 'two' }),
					expect.objectContaining({ message: 'one' })
				]
			});
		});
	});

	describe('end reasons', () => {
		it('records a stopped outcome after stop', async () => {
			const scope = createRootScope();
			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());
			expect(scope.outcome).toEqual({
				reason: 'stopped',
				error: undefined,
				cleanupErrors: []
			});
		});

		it('records a failed outcome with the error after fail', async () => {
			const scope = createRootScope();
			const error = coreErrors.createRecorded('MAKOO_TARGET_DETACHED', {
				details: {
					name: 'x',
					selector: '#x'
				}
			});
			scope.fail(error);
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());
			expect(scope.outcome).toEqual({ reason: 'failed', error, cleanupErrors: [] });
		});

		it('fails a scope whose setup throws and still runs its cleanups', async () => {
			const cleanup = vi.fn();
			const thrown = new MakooError('setup exploded', { code: 'MAKOO_X' });
			const scope = createRootScope();
			const child = scope.spawn({
				setup: (s) => {
					s.onCleanup(cleanup);
					throw thrown;
				}
			});

			await vi.waitFor(() => expect(child.outcome).toBeDefined());
			expect(child.outcome).toMatchObject({ reason: 'failed', error: thrown });
			expect(cleanup).toHaveBeenCalled();
		});

		it('fails the outcome when setup stops itself and then throws', async () => {
			const thrown = new Error('setup error after stop');
			const scope = createRootScope();
			const child = scope.spawn({
				setup: (s) => {
					s.stop();
					throw thrown;
				}
			});

			await vi.waitFor(() => expect(child.outcome).toBeDefined());
			expect(child.outcome).toMatchObject({ reason: 'failed', error: thrown });
		});

		it('calls ended exactly once with the final outcome', async () => {
			const ended = vi.fn();
			const scope = createRootScope({ ended });
			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());
			scope.fail(new Error('late'));
			expect(ended).toHaveBeenCalledTimes(1);
			expect(ended).toHaveBeenCalledWith(
				expect.objectContaining({ reason: 'stopped', cleanupErrors: [] })
			);
		});
	});

	describe('idempotence and reentry', () => {
		it('ignores a second stop and a stop during cleanup', async () => {
			const scope = createRootScope();
			scope.onCleanup(() => scope.stop());
			const cleanup = vi.fn();
			scope.onCleanup(cleanup);

			scope.stop();
			scope.stop();

			await vi.waitFor(() => expect(scope.outcome).toBeDefined());
			expect(cleanup).toHaveBeenCalledTimes(1);
		});

		it('runs onCleanup immediately on a sealed scope', async () => {
			const scope = createRootScope();
			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());
			const fn = vi.fn();
			scope.onCleanup(fn);
			expect(fn).toHaveBeenCalledTimes(1);
		});

		it('propagates a throw from cleanup registered after a scope has sealed', async () => {
			const scope = createRootScope();
			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());
			expect(() => scope.onCleanup(boom('late'))).toThrow('late');
		});

		it('returns a born-ended child without running its setup', async () => {
			const scope = createRootScope();
			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());
			const setup = vi.fn();
			const ended = vi.fn();
			const child = scope.spawn({ setup, ended });

			expect(child.isEnded).toBe(true);
			expect(setup).not.toHaveBeenCalled();
			expect(ended).not.toHaveBeenCalled();
			const cleanup = vi.fn();
			child.onCleanup(cleanup);
			expect(cleanup).toHaveBeenCalledTimes(1);
		});
	});

	describe('supervision', () => {
		it('escalate (default): a child failure ends the parent with the same error', async () => {
			const scope = createRootScope();
			const error = new MakooError('child failed', { code: 'MAKOO_X' });
			scope.spawn({
				setup: () => {
					throw error;
				}
			});

			await vi.waitFor(() => expect(scope.outcome).toBeDefined());
			expect(scope.outcome).toMatchObject({ reason: 'failed', error });
			expect(scope.isEnded).toBe(true);
		});

		it('maps a child error before escalating it while keeping the original child outcome', async () => {
			const scope = createRootScope();
			const error = new Error('child failed');
			const mappedError = new Error('mapped child failure');
			const escalateAs = vi.fn((_error: unknown) => mappedError);
			const child = scope.spawn({
				setup: () => {
					throw error;
				},
				errorHandles: { escalateAs }
			});

			await vi.waitFor(() => expect(scope.outcome).toBeDefined());
			expect(scope.outcome).toMatchObject({ reason: 'failed', error: mappedError });
			expect(child.outcome).toMatchObject({ reason: 'failed', error });
			expect(escalateAs).toHaveBeenCalledTimes(1);
			expect(escalateAs).toHaveBeenCalledWith(error);
		});

		it('does not map cleanup-only escalation', async () => {
			const scope = createRootScope();
			const cleanupError = new Error('child cleanup failed');
			const escalateAs = vi.fn((_error: unknown) => new Error('mapped'));
			const child = scope.spawn({
				setup: (s) =>
					s.onCleanup(() => {
						throw cleanupError;
					}),
				errorHandles: { escalateAs }
			});

			child.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());

			expect(scope.outcome).toMatchObject({
				reason: 'failed',
				error: undefined,
				cleanupErrors: [cleanupError]
			});
			expect(escalateAs).not.toHaveBeenCalled();
		});

		it('does not map an error under isolate supervision', async () => {
			const scope = createRootScope();
			const error = new Error('isolated child failed');
			const escalateAs = vi.fn((_error: unknown) => new Error('mapped'));
			const child = scope.spawn({
				supervision: 'isolate',
				setup: () => {
					throw error;
				},
				errorHandles: { escalateAs }
			});

			await vi.waitFor(() => expect(child.outcome).toBeDefined());
			expect(scope.isEnded).toBe(false);
			expect(child.outcome).toMatchObject({ reason: 'failed', error });
			expect(escalateAs).not.toHaveBeenCalled();
		});

		it('escalate: child cleanup errors are counted once when the parent tears down', async () => {
			const scope = createRootScope();
			scope.spawn({ setup: (s) => s.onCleanup(boom('child-cleanup')) });

			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());

			expect(scope.outcome?.cleanupErrors).toHaveLength(1);
			expect(scope.outcome).toMatchObject({
				reason: 'stopped',
				cleanupErrors: [expect.objectContaining({ message: 'child-cleanup' })]
			});
		});

		it('isolate: a failing child leaves the parent running and still reports its outcome', async () => {
			const scope = createRootScope();
			const ended = vi.fn();
			const child = scope.spawn({
				supervision: 'isolate',
				setup: () => {
					throw new MakooError('alone', { code: 'MAKOO_X' });
				},
				ended
			});

			await vi.waitFor(() => expect(child.outcome).toBeDefined());
			expect(child.outcome?.reason).toBe('failed');
			expect(ended).toHaveBeenCalled();
			expect(scope.isEnded).toBe(false);
			expect(scope.outcome).toBeUndefined();
		});

		it('isolate: child cleanup errors join the parent outcome when the parent tears down', async () => {
			const scope = createRootScope();
			scope.spawn({
				supervision: 'isolate',
				setup: (s) => s.onCleanup(boom('child-cleanup'))
			});
			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());

			expect(scope.outcome?.cleanupErrors).toEqual([
				expect.objectContaining({ message: 'child-cleanup' })
			]);
		});

		it('isolate: a child cleanup failure on its own stop leaves the parent running', async () => {
			const scope = createRootScope();
			const child = scope.spawn({
				supervision: 'isolate',
				setup: (s) => s.onCleanup(boom('child-cleanup'))
			});

			child.stop();
			await vi.waitFor(() => expect(child.outcome).toBeDefined());

			expect(scope.isEnded).toBe(false);
			expect(scope.outcome).toBeUndefined();
			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());
			expect(scope.outcome?.cleanupErrors).toEqual([]);
		});

		it('merges errors passed to addCleanupErrors during teardown into the outcome', async () => {
			const scope = createRootScope();
			// mount merges adapter-reported cleanup errors this way
			scope.onCleanup(() => scope.addCleanupErrors([new Error('adapter-cleanup')]));

			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());

			expect(scope.outcome?.cleanupErrors).toHaveLength(1);
		});

		it('waits to seal the parent until an already-ending child finishes tearing down', async () => {
			const sealedOrder: string[] = [];
			const parent = createRootScope({ ended: () => sealedOrder.push('parent') });
			const child = parent.spawn({
				supervision: 'isolate',
				ended: () => sealedOrder.push('child'),
				setup: (s) => {
					s.onCleanup(() => {
						parent.stop();
						expect(parent.outcome).toBeUndefined();
						throw new Error('child-late-cleanup');
					});
				}
			});

			child.stop();
			await vi.waitFor(() => expect(parent.outcome).toBeDefined());

			expect(sealedOrder).toEqual(['child', 'parent']);
			expect(parent.outcome?.cleanupErrors).toEqual([
				expect.objectContaining({ message: 'child-late-cleanup' })
			]);
		});
	});

	describe('in-operation tracking', () => {
		it('counts scope callbacks during setup, cleanup invocation, and seal reporting', async () => {
			const scopeCallbacks = { depth: 0 };
			const seen: number[] = [];
			const scope = createRootScope(
				{ ended: () => seen.push(scopeCallbacks.depth) },
				scopeCallbacks
			);
			scope.spawn({
				setup: (s) => {
					seen.push(scopeCallbacks.depth);
					s.onCleanup(async () => {
						seen.push(scopeCallbacks.depth);
						await Promise.resolve();
						seen.push(scopeCallbacks.depth);
					});
				}
			});
			expect(scopeCallbacks.depth).toBe(0);
			scope.stop();
			await vi.waitFor(() => expect(scope.outcome).toBeDefined());

			expect(seen).toEqual([1, 1, 0, 1]);
			expect(scopeCallbacks.depth).toBe(0);
		});
	});
});
