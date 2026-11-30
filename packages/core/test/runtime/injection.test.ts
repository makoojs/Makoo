import { afterEach, describe, expect, it, vi } from 'vitest';
import { coreErrors, type MakooError } from '../../src';
import {
	type BaseInjection,
	createInjection,
	createOperationContext,
	type InjectionHost,
	type InjectionKind,
	type SetupContext
} from '../../src/runtime/injection';
import { createDomObserver } from '../../src/runtime/observer';
import type { Scope } from '../../src/runtime/scope';

function createHarness() {
	const removed: BaseInjection[] = [];
	const diagnostics: MakooError[] = [];
	const open = { value: true };
	const ops = createOperationContext((injection) => removed.push(injection));
	const locks = new WeakSet<Element>();
	const host: InjectionHost = {
		defer: ops.defer,
		dirty: ops.dirty,
		operation: ops.operation,
		removed: ops.removed,
		track: ops.track,
		adapter: () => {
			throw new Error('unused adapter');
		},
		observer: createDomObserver(ops.operation),
		assertOpen: () => {
			if (!open.value) throw coreErrors.createThrowable('MAKOO_INSTANCE_DISPOSED');
		},
		listener: () => {
			throw new Error('unused listener');
		},
		getLocks: () => ({ isLocked: (el) => locks.has(el), lock: (el) => locks.add(el) }),
		diagnostic: (error) => diagnostics.push(error)
	};
	const spawn = <Declaration>(
		declaration: Declaration,
		kind: InjectionKind<Declaration, BaseInjection>,
		name: string
	) => createInjection(declaration, kind, name, host);
	return { host, ops, spawn, removed, diagnostics, open, locks };
}

/** Fake injection kind: `live` is controlled by an external flag; extra setup behavior can be injected. */
function fakeKind(active: 'mounted' | 'bound' | 'collecting' = 'mounted') {
	const state = { live: false };
	const hooks = {
		setup: undefined as undefined | ((scope: Scope, context: SetupContext) => void),
		cleanups: [] as (() => void)[]
	};
	const kind: InjectionKind<unknown, BaseInjection> = {
		kind: 'test',
		active,
		resolve: (declaration) => declaration,
		expose: () => ({}),
		setup: (scope, _declaration, context) => {
			context.internalExpose({ live: () => state.live });
			for (const fn of hooks.cleanups) scope.onCleanup(fn);
			hooks.setup?.(scope, context);
		}
	};
	return { kind, state, hooks };
}

// The changed signal goes through the injection's dirty: simulates match's facts changing
const markChanged = (injection: BaseInjection, host: InjectionHost) =>
	host.operation(() => host.dirty(injection));

describe('injection', () => {
	let consoleError: { mockRestore(): unknown } | undefined;
	afterEach(() => {
		consoleError?.mockRestore();
		consoleError = undefined;
	});

	describe('commands', () => {
		it('starts idle, runs setup on start, and ignores start while running', () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const setup = vi.fn();
			hooks.setup = setup;
			const injection = harness.spawn('d', kind, 'a');

			expect(injection.status).toBe('idle');
			expect(injection.lastError).toBeUndefined();
			injection.start();
			injection.start();
			expect(setup).toHaveBeenCalledTimes(1);
		});

		it('derives waiting while live() is false and the active word once live', () => {
			const harness = createHarness();
			const { kind, state } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');

			injection.start();
			expect(injection.status).toBe('waiting');

			state.live = true;
			markChanged(injection, harness.host);
			expect(injection.status).toBe('mounted');
		});

		it('returns the collecting word while running regardless of live', () => {
			const harness = createHarness();
			const { kind } = fakeKind('collecting');
			const injection = harness.spawn('d', kind, 'group');

			injection.start();
			expect(injection.status).toBe('collecting');
		});

		it('records a setup failure as failed with the thrown error as lastError', () => {
			consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const thrown = coreErrors.createRecorded('MAKOO_MOUNT_FAILED', { name: 'a' });
			hooks.setup = () => {
				throw thrown;
			};
			const injection = harness.spawn('d', kind, 'a');

			injection.start();

			expect(injection.status).toBe('failed');
			expect(injection.lastError).toBe(thrown);
			expect(consoleError).toHaveBeenCalledWith(thrown);
		});

		it('aggregates cleanup failures into INJECTION_CLEANUP_FAILED', () => {
			consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const failure = new Error('unmount failed');
			const later = new Error('second cleanup failed');
			hooks.cleanups = [
				() => {
					throw failure;
				},
				() => {
					throw later;
				}
			];
			const injection = harness.spawn('d', kind, 'a');

			injection.start();
			injection.stop();

			expect(injection.status).toBe('failed');
			expect(injection.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
			// Cleanup errors enter `errors` in the order they occur (the cleanups themselves run in reverse order)
			expect(injection.lastError?.errors).toEqual([later, failure]);
		});

		it('keeps lastError after stopping a failed injection and clears it on restart', () => {
			consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			hooks.cleanups = [
				() => {
					throw new Error('boom');
				}
			];
			const injection = harness.spawn('d', kind, 'a');

			injection.start();
			injection.stop();
			expect(injection.status).toBe('failed'); // a cleanup failure mid-stop → failed
			const kept = injection.lastError;

			injection.stop(); // stop on an already failed injection: consumes the outcome → idle, lastError kept
			expect(injection.status).toBe('idle');
			expect(injection.lastError).toBe(kept);

			hooks.cleanups = [];
			injection.start();
			expect(injection.status).toBe('waiting');
			expect(injection.lastError).toBeUndefined();
		});

		it('makes remove idempotent and rejects start after removal', () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');

			injection.start();
			injection.remove();
			injection.remove();

			expect(harness.removed).toEqual([injection]);
			expect(() => injection.start()).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
			);
		});

		it('rejects start when the instance is closed', () => {
			const harness = createHarness();
			harness.open.value = false;
			const injection = harness.spawn('d', fakeKind().kind, 'a');
			expect(() => injection.start()).toThrow(
				expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
			);
		});
	});

	describe('reentrancy', () => {
		it('runs a cross-injection start immediately even mid-operation', () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const a = harness.spawn('d', kind, 'a');
			const { kind: kindB, hooks: hooksB } = fakeKind();
			const b = harness.spawn('d', kindB, 'b');

			// The busy flag is per injection: calling B.start() during A's setup runs immediately since B is not transitioning
			const order: string[] = [];
			hooks.setup = () => {
				a.subscribe(() => order.push('notify'));
				b.start();
				order.push('after-start');
			};
			hooksB.setup = () => order.push('b-setup');

			a.start();

			expect(order).toEqual(['b-setup', 'after-start', 'notify']);
		});

		it('treats a start inside own setup as already satisfied', () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const setup = vi.fn();
			hooks.setup = setup;
			const injection = harness.spawn('d', kind, 'a');
			hooks.setup = (scope) => {
				setup(scope);
				injection.start(); // this injection is mid-transition → only sets the flag; the scope is already live, so the deferred start is a no-op
			};

			injection.start();
			expect(setup).toHaveBeenCalledTimes(1);
			expect(injection.status).toBe('waiting');
		});

		it('lets the stop() command during setup end the scope as stopped', () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			hooks.setup = () => injection.stop();

			injection.start();
			expect(injection.status).toBe('idle');
		});

		it('restarts a deferred start after a clean teardown', () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const setup = vi.fn();
			hooks.setup = setup;
			const injection = harness.spawn('d', kind, 'a');
			// A start() during cleanup (e.g. a restart inside an unmount hook) is registered as a deferred start
			hooks.cleanups = [() => injection.start()];

			injection.start();
			injection.stop();

			expect(setup).toHaveBeenCalledTimes(2);
			expect(injection.status).toBe('waiting');
		});

		it('drops a deferred start when the injection is removed during teardown', () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const setup = vi.fn();
			hooks.setup = setup;
			const injection = harness.spawn('d', kind, 'a');
			hooks.cleanups = [
				() => {
					injection.start();
					injection.remove();
				}
			];

			injection.start();
			injection.stop();

			expect(setup).toHaveBeenCalledTimes(1);
			expect(harness.removed).toEqual([injection]);
			expect(injection.status).toBe('idle');
		});

		it('voids a deferred start when the teardown failed, staying failed', () => {
			consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			hooks.cleanups = [
				() => injection.start(),
				() => {
					throw new Error('cleanup boom');
				}
			];

			injection.start();
			injection.stop();

			expect(injection.status).toBe('failed');
			expect(injection.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		});

		it('runs a subscriber-issued command immediately as a new outermost operation', () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const a = harness.spawn('d', kind, 'a');
			const { kind: kindB, hooks: hooksB } = fakeKind();
			const b = harness.spawn('d', kindB, 'b');

			const order: string[] = [];
			hooksB.setup = () => order.push('b-setup');
			a.subscribe(() => {
				order.push('a-notify');
				b.start();
			});
			b.subscribe(() => order.push('b-notify'));

			a.start();

			// Subscribers run at depth 0: their commands are new outermost operations that run immediately, with merged notifications following as usual
			expect(order).toEqual(['a-notify', 'b-setup', 'b-notify']);
		});
	});

	describe('teardown reentrancy', () => {
		it('does not consume the in-flight outcome when stop() is reentered mid-teardown', () => {
			consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			hooks.cleanups = [
				() => injection.stop(),
				() => {
					throw new Error('cleanup boom');
				}
			];

			injection.start();
			injection.stop();

			// The reentered stop() is a no-op; the in-flight teardown settles to failed on its own
			expect(injection.status).toBe('failed');
			expect(injection.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		});

		it('settles a mid-teardown remove() once the in-flight end completes', () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			hooks.cleanups = [() => injection.remove()];

			injection.start();
			injection.stop();

			expect(harness.removed).toEqual([injection]);
			expect(injection.status).toBe('idle');
		});

		it('removes immediately mid-teardown and still settles the cleanup failure', () => {
			consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			hooks.cleanups = [
				() => injection.remove(),
				() => {
					throw new Error('cleanup boom');
				}
			];

			injection.start();
			injection.stop();

			// remove() is terminal at once and frees the name; the in-flight end still reports
			expect(harness.removed).toEqual([injection]);
			expect(injection.status).toBe('failed');
			expect(injection.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		});

		it('unregisters even when remove() teardown fails, reporting failed', () => {
			consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			hooks.cleanups = [
				() => {
					throw new Error('unbind boom');
				}
			];

			injection.start();
			injection.remove();

			expect(harness.removed).toEqual([injection]);
			expect(injection.status).toBe('failed');
			expect(injection.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
			expect(() => injection.start()).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
			);
		});
	});

	describe('notifications', () => {
		it('notifies subscribers once per change with merged final state', () => {
			const harness = createHarness();
			const { kind, state } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			const seen: string[] = [];
			injection.subscribe(() => seen.push(injection.status));

			injection.start();
			state.live = true;
			markChanged(injection, harness.host);

			expect(seen).toEqual(['waiting', 'mounted']);
		});

		it('notifies in registration order when several injections change in one operation', () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const a = harness.spawn('d', kind, 'a');
			const b = harness.spawn('d', kind, 'b');
			const order: string[] = [];
			a.subscribe(() => order.push('a'));
			b.subscribe(() => order.push('b'));

			harness.host.operation(() => {
				a.start();
				b.start();
			});

			expect(order).toEqual(['a', 'b']);
		});

		it('notifies removed injections in registration order for their final notification', () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const a = harness.spawn('d', kind, 'a');
			const b = harness.spawn('d', kind, 'b');
			const order: string[] = [];
			a.subscribe(() => order.push('a'));
			b.subscribe(() => order.push('b'));

			harness.host.operation(() => {
				a.start();
				b.start();
			});
			order.length = 0;

			harness.host.operation(() => {
				a.remove();
				b.stop();
			});

			expect(order).toEqual(['a', 'b']);
		});

		it('keeps notifying other subscribers when one throws and emits a diagnostic', () => {
			consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const harness = createHarness();
			const { kind } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			const reached = vi.fn();
			injection.subscribe(() => {
				throw new Error('subscriber exploded');
			});
			injection.subscribe(reached);

			injection.start();

			expect(reached).toHaveBeenCalledTimes(1);
			expect(harness.diagnostics).toEqual([
				expect.objectContaining({ code: 'MAKOO_STATE_SUBSCRIBER_FAILED' })
			]);
		});

		it('delivers a final notification to a removed injection after it leaves the registry', () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			injection.start();
			const seen: string[] = [];
			injection.subscribe(() => seen.push(injection.status));

			injection.remove();

			expect(harness.removed).toEqual([injection]);
			expect(seen).toEqual(['idle']);
		});

		it('stops notifying after unsubscribe', () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			const fn = vi.fn();
			const off = injection.subscribe(fn);
			injection.start();
			off();
			injection.stop();
			expect(fn).toHaveBeenCalledTimes(1);
		});
	});
});
