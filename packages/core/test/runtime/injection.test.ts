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

function createHarness() {
	const removed: BaseInjection[] = [];
	const diagnostics: MakooError[] = [];
	const open = { value: true };
	const ops = createOperationContext(
		(injection) => removed.push(injection),
		() => {}
	);
	const locks = new WeakSet<Element>();
	const host: InjectionHost = {
		defer: ops.defer,
		dirty: ops.dirty,
		operation: ops.operation,
		removed: ops.removed,
		track: ops.track,
		observer: createDomObserver(ops.operation),
		assertOpen: () => {
			if (!open.value) throw coreErrors.createThrowable('MAKOO_INSTANCE_DISPOSED');
		},
		mount: () => {
			throw new Error('unused mount');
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

/** Fake injection kind: live once a `.live` element is matched; extra setup behavior can be injected. */
function fakeKind(active: 'mounted' | 'bound' | 'collecting' = 'mounted') {
	const hooks = {
		setup: undefined as undefined | ((setupContext: SetupContext) => void),
		cleanups: [] as (() => void)[]
	};
	const kind: InjectionKind<unknown, BaseInjection> = {
		kind: 'test',
		active,
		resolve: (declaration) => declaration,
		create: () => ({
			expose: {},
			setup: (setupContext) => {
				setupContext.match('first', '.live', { reinject: true }, () => {});
				for (const fn of hooks.cleanups) setupContext.onCleanup(fn);
				hooks.setup?.(setupContext);
			}
		})
	};
	return { kind, hooks };
}

const showLiveTarget = () =>
	document.body.insertAdjacentHTML('beforeend', '<div class="live"></div>');

describe('injection', () => {
	let consoleError: { mockRestore(): unknown } | undefined;
	afterEach(() => {
		document.body.innerHTML = '';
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

		it('derives waiting until its match is live, then the active word', async () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');

			injection.start();
			expect(injection.status).toBe('waiting');

			showLiveTarget();
			await vi.waitFor(() => expect(injection.status).toBe('mounted'));
		});

		it('returns the collecting word while running regardless of live', () => {
			const harness = createHarness();
			const { kind } = fakeKind('collecting');
			const injection = harness.spawn('d', kind, 'group');

			injection.start();
			expect(injection.status).toBe('collecting');
		});

		it('records a setup failure as failed with the thrown error as lastError', async () => {
			consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const thrown = coreErrors.createRecorded('MAKOO_MOUNT_FAILED', {
				details: { name: 'a' }
			});
			hooks.setup = () => {
				throw thrown;
			};
			const injection = harness.spawn('d', kind, 'a');

			injection.start();
			await vi.waitFor(() => expect(injection.status).toBe('failed'));

			expect(injection.status).toBe('failed');
			expect(injection.lastError).toBe(thrown);
			expect(consoleError).toHaveBeenCalledWith(thrown);
		});

		it('aggregates cleanup failures into INJECTION_CLEANUP_FAILED', async () => {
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
			await vi.waitFor(() => expect(injection.status).toBe('failed'));

			expect(injection.status).toBe('failed');
			expect(injection.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
			// Cleanup errors enter `errors` in the order they occur (the cleanups themselves run in reverse order)
			expect(injection.lastError?.errors).toEqual([later, failure]);
		});

		it('keeps lastError after stopping a failed injection and clears it on restart', async () => {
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
			await vi.waitFor(() => expect(injection.status).toBe('failed'));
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
			hooks.setup = (setupContext) => {
				setup(setupContext);
				injection.start(); // this injection is mid-transition → only sets the flag; the scope is already live, so the deferred start is a no-op
			};

			injection.start();
			expect(setup).toHaveBeenCalledTimes(1);
			expect(injection.status).toBe('waiting');
		});

		it('lets the stop() command during setup end the scope as stopped', async () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			hooks.setup = () => injection.stop();

			injection.start();
			await vi.waitFor(() => expect(injection.status).toBe('idle'));
			expect(injection.status).toBe('idle');
		});

		it('keeps the restarted round reachable when stop-stop-start runs inside setup', async () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			let round = 0;
			const injection = harness.spawn('d', kind, 'a');
			hooks.setup = () => {
				round++;
				if (round !== 1) return;
				injection.stop();
				injection.stop();
				injection.start();
			};

			injection.start();
			await vi.waitFor(() => expect(round).toBe(2));
			expect(round).toBe(2);
			expect(injection.status).toBe('waiting');
			injection.stop();
			await vi.waitFor(() => expect(injection.status).toBe('idle'));
			expect(injection.status).toBe('idle');
			expect(round).toBe(2);
		});

		it('defers the restart instead of nesting it inside the running setup', async () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const events: string[] = [];
			let round = 0;
			const injection = harness.spawn('d', kind, 'a');
			hooks.setup = () => {
				round++;
				if (round !== 1) {
					events.push('round2-setup');
					return;
				}
				injection.stop();
				injection.stop();
				injection.start();
				events.push('round1-tail');
			};

			injection.start();
			await vi.waitFor(() => expect(events).toHaveLength(2));
			expect(events).toEqual(['round1-tail', 'round2-setup']);
		});

		it('restarts a deferred start after a clean teardown', async () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const setup = vi.fn();
			hooks.setup = setup;
			const injection = harness.spawn('d', kind, 'a');
			// A start() during cleanup (e.g. a restart inside an unmount hook) is registered as a deferred start
			hooks.cleanups = [() => injection.start()];

			injection.start();
			injection.stop();

			await vi.waitFor(() => expect(setup).toHaveBeenCalledTimes(2));
			expect(setup).toHaveBeenCalledTimes(2);
			expect(injection.status).toBe('waiting');
		});

		it('drops a deferred start when the injection is removed during teardown', async () => {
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

			await vi.waitFor(() => expect(harness.removed).toEqual([injection]));
			expect(setup).toHaveBeenCalledTimes(1);
			expect(harness.removed).toEqual([injection]);
			expect(injection.status).toBe('idle');
		});

		it('voids a deferred start when the teardown failed, staying failed', async () => {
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

			await vi.waitFor(() => expect(injection.status).toBe('failed'));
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
		it('does not consume the in-flight outcome when stop() is reentered mid-teardown', async () => {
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
			await vi.waitFor(() => expect(injection.status).toBe('failed'));
			expect(injection.status).toBe('failed');
			expect(injection.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		});

		it('settles a mid-teardown remove() once the in-flight end completes', async () => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			hooks.cleanups = [() => injection.remove()];

			injection.start();
			injection.stop();

			await vi.waitFor(() => expect(harness.removed).toEqual([injection]));
			expect(harness.removed).toEqual([injection]);
			expect(injection.status).toBe('idle');
		});

		it('removes immediately mid-teardown and still settles the cleanup failure', async () => {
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
			await vi.waitFor(() => expect(injection.status).toBe('failed'));
			expect(harness.removed).toEqual([injection]);
			expect(injection.status).toBe('failed');
			expect(injection.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		});

		it('unregisters even when remove() teardown fails, reporting failed', async () => {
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

			await vi.waitFor(() => expect(injection.status).toBe('failed'));
			expect(harness.removed).toEqual([injection]);
			expect(injection.status).toBe('failed');
			expect(injection.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
			expect(() => injection.start()).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
			);
		});
	});

	describe('notifications', () => {
		it('notifies subscribers once per change with merged final state', async () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			const seen: string[] = [];
			injection.subscribe(() => seen.push(injection.status));

			injection.start();
			showLiveTarget();

			await vi.waitFor(() => expect(seen).toEqual(['waiting', 'mounted']));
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

		it('notifies removed injections in registration order for their final notification', async () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const a = harness.spawn('d', kind, 'a');
			const b = harness.spawn('d', kind, 'b');
			const order: string[] = [];
			a.subscribe(() => order.push(`a:${a.status}`));
			b.subscribe(() => order.push(`b:${b.status}`));

			harness.host.operation(() => {
				a.start();
				b.start();
			});
			order.length = 0;

			harness.host.operation(() => {
				a.remove();
				b.stop();
			});

			await vi.waitFor(() => expect([a.status, b.status]).toEqual(['idle', 'idle']));
			expect(order).toEqual(['a:stopping', 'b:stopping', 'a:idle', 'b:idle']);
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

		it('delivers a final notification to a removed injection after it leaves the registry', async () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			injection.start();
			const seen: string[] = [];
			injection.subscribe(() => seen.push(injection.status));

			injection.remove();

			await vi.waitFor(() => expect(injection.status).toBe('idle'));
			expect(harness.removed).toEqual([injection]);
			expect(seen).toEqual(['stopping', 'idle']);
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
