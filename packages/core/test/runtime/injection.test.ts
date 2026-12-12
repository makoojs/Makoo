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
	const scopeCallbacks = { depth: 0 };
	const removingInjections = new Set<BaseInjection>();
	const ops = createOperationContext(
		(injection) => removed.push(injection),
		() => {}
	);
	const locks = new WeakSet<Element>();
	const host: InjectionHost = {
		defer: ops.defer,
		dirty: ops.dirty,
		operation: ops.operation,
		track: ops.track,
		removal: {
			add: (injection) => {
				removingInjections.add(injection);
			},
			delete: (injection) => {
				removingInjections.delete(injection);
				ops.removed(injection);
			},
			has: (name) => [...removingInjections].some((injection) => injection.name === name)
		},
		observer: createDomObserver(ops.operation),
		scopeCallbacks,
		assertOpen: () => {
			if (!open.value) throw coreErrors.createThrowable('MAKOO_INSTANCE_DISPOSED');
		},
		assertOutsideScopeCallback: (call) => {
			if (scopeCallbacks.depth > 0)
				throw coreErrors.createThrowable('MAKOO_CALL_INSIDE_SCOPE_CALLBACK', {
					details: { call }
				});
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

		it('makes remove idempotent and rejects start after removal', async () => {
			const harness = createHarness();
			const { kind } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');

			injection.start();
			injection.remove();
			injection.remove();

			await vi.waitFor(() => expect(harness.removed).toEqual([injection]));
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

	describe('control calls inside scope callbacks', () => {
		it.each([
			'start',
			'stop',
			'remove'
		] as const)('rejects %s called from its own setup', async (call) => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			let caught: unknown;
			hooks.setup = () => {
				try {
					injection[call]();
				} catch (error) {
					caught = error;
				}
			};

			injection.start();

			expect(caught).toMatchObject({
				code: 'MAKOO_CALL_INSIDE_SCOPE_CALLBACK',
				category: 'control',
				details: { call }
			});
			expect(injection.status).toBe('waiting');
			injection.stop();
			await vi.waitFor(() => expect(injection.status).toBe('idle'));
		});

		it.each([
			'start',
			'stop',
			'remove'
		] as const)('rejects %s called from its own cleanup', async (call) => {
			const harness = createHarness();
			const { kind, hooks } = fakeKind();
			const injection = harness.spawn('d', kind, 'a');
			let caught: unknown;
			hooks.cleanups = [
				() => {
					try {
						injection[call]();
					} catch (error) {
						caught = error;
					}
				}
			];

			injection.start();
			injection.stop();
			await vi.waitFor(() => expect(injection.status).toBe('idle'));

			expect(caught).toMatchObject({
				code: 'MAKOO_CALL_INSIDE_SCOPE_CALLBACK',
				category: 'control',
				details: { call }
			});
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

			expect(order).toEqual(['a-notify', 'b-setup', 'b-notify']);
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
