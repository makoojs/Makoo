import { describe, expect, it, vi } from 'vitest';
import { coreErrors, MakooError } from '../../src';
import { createScope, type ScopeOptions } from '../../src/runtime/scope';

const boom = (label: string) => () => {
	throw new Error(label);
};

const createRootScope = (options: Omit<ScopeOptions, 'setup'> = {}) =>
	createScope({ ...options, setup: () => {} });

describe('scope', () => {
	describe('stop order and aggregation', () => {
		it('stops child scopes before its own cleanups, which run in reverse order', () => {
			const order: string[] = [];
			const scope = createRootScope();
			scope.onCleanup(() => order.push('first'));
			scope.onCleanup(() => order.push('second'));
			const child = scope.spawn({ setup: (s) => s.onCleanup(() => order.push('child')) });
			scope.spawn({ setup: (s) => s.onCleanup(() => order.push('child2')) });

			scope.stop();

			expect(child.isEnded).toBe(true);
			expect(order).toEqual(['child', 'child2', 'second', 'first']);
		});

		it('stops a whole subtree depth-first', () => {
			const order: string[] = [];
			const scope = createRootScope();
			scope.onCleanup(() => order.push('root'));
			scope.spawn({
				setup: (s) => {
					s.onCleanup(() => order.push('child'));
					s.spawn({ setup: (g) => g.onCleanup(() => order.push('grandchild')) });
				}
			});

			scope.stop();

			expect(order).toEqual(['grandchild', 'child', 'root']);
		});

		it('runs every cleanup even when earlier ones throw, and collects the errors', () => {
			const scope = createRootScope();
			const reached = vi.fn();
			scope.onCleanup(boom('one'));
			scope.onCleanup(reached);
			scope.onCleanup(boom('two'));

			scope.stop();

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
		it('records a stopped outcome after stop', () => {
			const scope = createRootScope();
			scope.stop();
			expect(scope.outcome).toEqual({
				reason: 'stopped',
				error: undefined,
				cleanupErrors: []
			});
		});

		it('records a failed outcome with the error after fail', () => {
			const scope = createRootScope();
			const error = coreErrors.createRecorded('MAKOO_TARGET_DETACHED', {
				details: {
					name: 'x',
					selector: '#x'
				}
			});
			scope.fail(error);
			expect(scope.outcome).toEqual({ reason: 'failed', error, cleanupErrors: [] });
		});

		it('fails a scope whose setup throws and still runs its cleanups', () => {
			const cleanup = vi.fn();
			const thrown = new MakooError('setup exploded', { code: 'MAKOO_X' });
			const scope = createRootScope();
			const child = scope.spawn({
				setup: (s) => {
					s.onCleanup(cleanup);
					throw thrown;
				}
			});

			expect(child.outcome).toMatchObject({ reason: 'failed', error: thrown });
			expect(cleanup).toHaveBeenCalled();
		});

		it('fails the outcome when setup stops itself and then throws', () => {
			const thrown = new Error('setup error after stop');
			const scope = createRootScope();
			const child = scope.spawn({
				setup: (s) => {
					s.stop();
					throw thrown;
				}
			});

			expect(child.outcome).toMatchObject({ reason: 'failed', error: thrown });
		});

		it('calls ended exactly once with the final outcome', () => {
			const ended = vi.fn();
			const scope = createRootScope({ ended });
			scope.stop();
			scope.fail(new Error('late'));
			expect(ended).toHaveBeenCalledTimes(1);
			expect(ended).toHaveBeenCalledWith(
				expect.objectContaining({ reason: 'stopped', cleanupErrors: [] })
			);
		});
	});

	describe('idempotence and reentry', () => {
		it('ignores a second stop and a stop during cleanup', () => {
			const scope = createRootScope();
			scope.onCleanup(() => scope.stop());
			const cleanup = vi.fn();
			scope.onCleanup(cleanup);

			scope.stop();
			scope.stop();

			expect(cleanup).toHaveBeenCalledTimes(1);
		});

		it('runs onCleanup immediately on an ended scope', () => {
			const scope = createRootScope();
			scope.stop();
			const fn = vi.fn();
			scope.onCleanup(fn);
			expect(fn).toHaveBeenCalledTimes(1);
		});

		it('propagates a throw from cleanup registered after the scope ended to the caller', () => {
			const scope = createRootScope();
			scope.stop();
			expect(() => scope.onCleanup(boom('late'))).toThrow('late');
		});

		it('returns a born-ended child without running its setup', () => {
			const scope = createRootScope();
			scope.stop();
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
		it('escalate (default): a child failure ends the parent with the same error', () => {
			const scope = createRootScope();
			const error = new MakooError('child failed', { code: 'MAKOO_X' });
			scope.spawn({
				setup: () => {
					throw error;
				}
			});

			expect(scope.outcome).toMatchObject({ reason: 'failed', error });
			expect(scope.isEnded).toBe(true);
		});

		it('maps a child error before escalating it while keeping the original child outcome', () => {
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

			expect(scope.outcome).toMatchObject({ reason: 'failed', error: mappedError });
			expect(child.outcome).toMatchObject({ reason: 'failed', error });
			expect(escalateAs).toHaveBeenCalledTimes(1);
			expect(escalateAs).toHaveBeenCalledWith(error);
		});

		it('does not map cleanup-only escalation', () => {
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

			expect(scope.outcome).toMatchObject({
				reason: 'failed',
				error: undefined,
				cleanupErrors: [cleanupError]
			});
			expect(escalateAs).not.toHaveBeenCalled();
		});

		it('does not map an error under isolate supervision', () => {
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

			expect(scope.isEnded).toBe(false);
			expect(child.outcome).toMatchObject({ reason: 'failed', error });
			expect(escalateAs).not.toHaveBeenCalled();
		});

		it('escalate: child cleanup errors are counted once when the parent tears down', () => {
			const scope = createRootScope();
			scope.spawn({ setup: (s) => s.onCleanup(boom('child-cleanup')) });

			scope.stop();

			expect(scope.outcome?.cleanupErrors).toHaveLength(1);
			expect(scope.outcome).toMatchObject({
				reason: 'stopped',
				cleanupErrors: [expect.objectContaining({ message: 'child-cleanup' })]
			});
		});

		it('isolate: a failing child leaves the parent running and still reports its outcome', () => {
			const scope = createRootScope();
			const ended = vi.fn();
			const child = scope.spawn({
				supervision: 'isolate',
				setup: () => {
					throw new MakooError('alone', { code: 'MAKOO_X' });
				},
				ended
			});

			expect(child.outcome?.reason).toBe('failed');
			expect(ended).toHaveBeenCalled();
			expect(scope.isEnded).toBe(false);
			expect(scope.outcome).toBeUndefined();
		});

		it('isolate: child cleanup errors join the parent outcome when the parent tears down', () => {
			const scope = createRootScope();
			scope.spawn({
				supervision: 'isolate',
				setup: (s) => s.onCleanup(boom('child-cleanup'))
			});
			scope.stop();

			expect(scope.outcome?.cleanupErrors).toEqual([
				expect.objectContaining({ message: 'child-cleanup' })
			]);
		});

		it('isolate: a child cleanup failure on its own stop leaves the parent running', () => {
			const scope = createRootScope();
			const child = scope.spawn({
				supervision: 'isolate',
				setup: (s) => s.onCleanup(boom('child-cleanup'))
			});

			child.stop();

			expect(scope.isEnded).toBe(false);
			expect(scope.outcome).toBeUndefined();
			scope.stop();
			expect(scope.outcome?.cleanupErrors).toEqual([]);
		});

		it('merges errors passed to addCleanupErrors during teardown into the outcome', () => {
			const scope = createRootScope();
			// mount merges adapter-reported cleanup errors this way
			scope.onCleanup(() => scope.addCleanupErrors([new Error('adapter-cleanup')]));

			scope.stop();

			expect(scope.outcome?.cleanupErrors).toHaveLength(1);
		});

		it('waits to seal the parent until an already-ending child finishes tearing down', () => {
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

			expect(sealedOrder).toEqual(['child', 'parent']);
			expect(parent.outcome?.cleanupErrors).toEqual([
				expect.objectContaining({ message: 'child-late-cleanup' })
			]);
		});
	});

	describe('in-operation tracking', () => {
		it('reports the tree as busy while setup or teardown is running', () => {
			const seen: boolean[] = [];
			const scope = createRootScope();
			scope.spawn({
				setup: (s) => {
					seen.push(scope.isTransitioning);
					s.onCleanup(() => seen.push(scope.isTransitioning));
				}
			});
			seen.push(scope.isTransitioning);
			scope.stop();
			seen.push(scope.isTransitioning);

			// Order: inside setup → after spawn → during stop's cleanup → after stop
			expect(seen).toEqual([true, false, true, false]);
		});
	});
});
