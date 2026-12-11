import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
	AdapterMountParams,
	ComponentEachInjection,
	ComponentInjection,
	ListenerInjection,
	MountAdapter
} from '../src';
import { coreErrors, createMakoo, inject, injectEach, listen } from '../src';

describe('control races and cleanup failure', () => {
	const handles: Array<ComponentEachInjection | ComponentInjection | ListenerInjection> = [];
	beforeEach(() => {
		document.body.replaceChildren();
		vi.useFakeTimers();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(async () => {
		for (const handle of handles.splice(0)) handle.remove();
		await vi.advanceTimersByTimeAsync(0);
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		vi.useRealTimers();
		document.body.replaceChildren();
	});

	function componentOf(core: ReturnType<typeof createMakoo>, name: string): ComponentInjection {
		const found = core.injection(name);
		if (found.kind !== 'component') throw new Error(`Expected component "${name}"`);
		return found;
	}

	function adapter(
		mount: MountAdapter['mount'],
		unmount: MountAdapter['unmount'] = async () => {}
	): MountAdapter {
		return { mount, unmount };
	}

	function isComponentInjection(
		injection: AdapterMountParams['injection']
	): injection is ComponentInjection {
		return injection.kind === 'component';
	}

	function hostElement() {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		return host;
	}

	it.each([
		false,
		true
	])('locks the element on an adapter mount cleanup failure, with container cleanup failure=%s', async (failContainerCleanup) => {
		const host = hostElement();
		const frameworkCleanup = new Error('framework cleanup failed');
		const mountCause = new Error('mount failed');
		const mountError = coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
			details: { name: 'panel' },
			cause: mountCause,
			errors: [frameworkCleanup]
		});
		const containerError = new Error('container cleanup failed');
		const unmount = vi.fn(async () => {});
		const mount = vi.fn(({ container }: AdapterMountParams) => {
			if (failContainerCleanup) {
				vi.spyOn(container, 'remove').mockImplementation(() => {
					throw containerError;
				});
			}
			throw mountError;
		});
		const core = createMakoo();
		const plainAdapter = adapter(mount, unmount);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('failed');
		const diagnostic = panel.lastError;
		expect(diagnostic).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: expect.arrayContaining([
				expect.objectContaining({ code: 'MAKOO_MOUNT_FAILED', cause: mountCause }),
				frameworkCleanup
			])
		});
		expect(diagnostic?.errors).toHaveLength(failContainerCleanup ? 3 : 2);
		if (failContainerCleanup)
			expect(diagnostic?.errors?.[2]).toMatchObject({ cause: containerError });
		expect(mount).toHaveBeenCalledOnce();
		expect(unmount).not.toHaveBeenCalled();
		expect(host.children.length).toBe(failContainerCleanup ? 1 : 0);

		// Cleanup failure locks only the element; restarting skips it and waits.
		panel.start();
		expect(panel.status).toBe('waiting');
		expect(mount).toHaveBeenCalledOnce();
		panel.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('idle');
	});

	it('settles a mount stop before an idle subscriber starts another execution', async () => {
		let mounts = 0;
		const core = createMakoo();
		const plainAdapter = adapter(({ injection }) => {
			if (!isComponentInjection(injection)) throw new Error('Expected a component');
			mounts += 1;
			if (mounts === 1) injection.stop();
			return mounts;
		});
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		const unsubscribe = panel.subscribe(() => {
			if (panel.status === 'idle') {
				unsubscribe();
				panel.start();
			}
		});
		hostElement();
		await vi.advanceTimersByTimeAsync(0);
		expect(mounts).toBe(2);
		expect(panel.status).toBe('mounted');
		expect(panel.lastError).toBeUndefined();
	});

	it('records the throw as failure when mount stops itself and then throws', async () => {
		hostElement();
		const core = createMakoo();
		const plainAdapter = adapter(({ injection }) => {
			if (!isComponentInjection(injection)) throw new Error('Expected a component');
			injection.stop();
			throw new Error('mount failed after stop');
		});
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('failed');
		expect(panel.lastError).toBeDefined();
	});

	it('cleans up the mount handle once when mount stops itself synchronously', async () => {
		const host = hostElement();
		const events: string[] = [];
		const core = createMakoo();
		const plainAdapter = adapter(
			({ injection }: AdapterMountParams) => {
				if (!isComponentInjection(injection)) throw new Error('Expected a component');
				events.push('mount');
				injection.stop();
				injection.stop();
				events.push('mount-return');
				return 'handle';
			},
			async (handle) => {
				events.push(`unmount:${String(handle)}`);
			}
		);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		await vi.advanceTimersByTimeAsync(0);
		expect(events).toEqual(['mount', 'mount-return', 'unmount:handle']);
		expect(host.querySelector('div')).toBeNull();
		expect(panel.status).toBe('idle');
	});

	it.each([
		'component',
		'listener'
	])('shares the completed %s stop with an idle subscriber before restart', async (kind) => {
		hostElement();
		const core = createMakoo();
		const plainAdapter = adapter(() => 'handle');
		core.apply([
			kind === 'component'
				? inject({
						name: 'feature',
						injectAt: '#host',
						adapter: plainAdapter,
						component: {}
					})
				: listen({ name: 'feature', listenAt: '#host', type: 'click', callback() {} })
		]);
		const feature =
			kind === 'component' ? componentOf(core, 'feature') : core.listener('feature');
		handles.push(feature);
		let repeated = false;
		const unsubscribe = feature.subscribe(() => {
			if (feature.status === 'idle') {
				unsubscribe();
				repeated = true;
				feature.stop();
				feature.start();
			}
		});
		feature.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(repeated).toBe(true);
		expect(feature.status).toBe(kind === 'component' ? 'mounted' : 'bound');
	});

	it('starts one later execution after stop then start, and stays stopped after stop then start then stop', async () => {
		const host = hostElement();
		const mounts: string[] = [];
		let mode: 'restart' | 'cancel' = 'restart';
		const core = createMakoo();
		const plainAdapter = adapter(({ injection }) => {
			if (!isComponentInjection(injection)) throw new Error('Expected a component');
			mounts.push(mode);
			if (mounts.length === 1) {
				injection.stop();
				injection.start();
				if (mode === 'cancel') injection.stop();
			}
			return mounts.length;
		});
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		await vi.advanceTimersByTimeAsync(0);
		expect(mounts).toEqual(['restart', 'restart']);
		expect(panel.status).toBe('mounted');
		expect(host.querySelectorAll('div')).toHaveLength(1);
		mode = 'cancel';
		mounts.length = 0;
		panel.stop();
		panel.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(mounts).toEqual(['cancel']);
		expect(panel.status).toBe('idle');
	});

	it.each([
		'restart',
		'cancel',
		'fail'
	] as const)('defers a start issued while an asynchronous unmount is pending: %s', async (mode) => {
		const host = hostElement();
		let settleUnmount = { resolve: () => {}, reject: (_reason: unknown) => {} };
		let unmountStarted = false;
		const mount = vi.fn(() => 'handle');
		const core = createMakoo();
		const plainAdapter = adapter(
			mount,
			() =>
				new Promise<void>((resolve, reject) => {
					settleUnmount = { resolve, reject };
					unmountStarted = true;
				})
		);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		const statuses: string[] = [];
		panel.subscribe(() => statuses.push(panel.status));

		panel.stop();
		panel.start();
		if (mode === 'cancel') panel.stop();
		expect(panel.status).toBe('stopping');
		expect(mount).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(0);
		expect(unmountStarted).toBe(true);

		if (mode === 'fail') settleUnmount.reject(new Error('unmount failed'));
		else settleUnmount.resolve();
		await vi.advanceTimersByTimeAsync(0);
		const expected = { restart: 'mounted', cancel: 'idle', fail: 'failed' } as const;
		expect(panel.status).toBe(expected[mode]);
		expect(statuses).toEqual(['stopping', expected[mode]]);
		expect(mount).toHaveBeenCalledTimes(mode === 'restart' ? 2 : 1);
		expect(host.querySelectorAll('div')).toHaveLength(mode === 'restart' ? 1 : 0);
	});

	it('drops a queued start when remove wins during mount', async () => {
		hostElement();
		const core = createMakoo();
		const mount = vi.fn(({ injection }: AdapterMountParams) => {
			if (!isComponentInjection(injection)) throw new Error('Expected a component');
			injection.stop();
			injection.start();
			injection.remove();
			return 'handle';
		});
		const plainAdapter = adapter(mount);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		await vi.advanceTimersByTimeAsync(0);
		expect(mount).toHaveBeenCalledOnce();
		expect(() => core.injection('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
	});

	it('keeps only the latest intent issued while unmount is running', async () => {
		hostElement();
		let mounts = 0;
		let mode: 'restart' | 'cancel' | 'remove' = 'restart';
		const core = createMakoo();
		const plainAdapter = adapter(
			async () => {
				mounts += 1;
				return mounts;
			},
			async () => {
				const panel = componentOf(core, 'panel');
				if (mode === 'remove') {
					panel.remove();
					return;
				}
				panel.start();
				if (mode === 'cancel') panel.stop();
			}
		);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		panel.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(mounts).toBe(2);
		expect(panel.status).toBe('mounted');
		mode = 'cancel';
		panel.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(mounts).toBe(2);
		expect(panel.status).toBe('idle');
		panel.start();
		expect(mounts).toBe(3);
		expect(panel.status).toBe('mounted');
		mode = 'remove';
		panel.remove();
		await vi.advanceTimersByTimeAsync(0);
		expect(mounts).toBe(3);
		expect(() => core.injection('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
	});

	it('still removes the container when unmount throws and voids a start issued during unmount', async () => {
		const host = hostElement();
		const core = createMakoo();
		const mount = vi.fn(() => 'handle');
		const unmount = vi.fn(() => {
			componentOf(core, 'panel').start();
			throw new Error('unmount failed');
		});
		const plainAdapter = adapter(mount, unmount);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		const container = host.querySelector('div');
		panel.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('failed');
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [
				expect.objectContaining({
					code: 'MAKOO_UNMOUNT_FAILED',
					cause: expect.objectContaining({ message: 'unmount failed' })
				})
			]
		});
		expect(unmount).toHaveBeenCalledOnce();
		expect(mount).toHaveBeenCalledOnce();
		expect(container?.isConnected).toBe(false);

		// A second stop consumes the settled failure into idle while preserving lastError.
		panel.stop();
		expect(panel.status).toBe('idle');
		expect(panel.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		expect(unmount).toHaveBeenCalledOnce();

		// remove() unregisters immediately even after a prior cleanup failure.
		panel.remove();
		expect(() => core.injection('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
	});

	it('preserves the mount error when a later cleanup step fails', async () => {
		const host = hostElement();
		const unmount = vi.fn(async () => {});
		const core = createMakoo();
		const plainAdapter = adapter(({ container }) => {
			vi.spyOn(container, 'remove').mockImplementation(() => {
				throw new Error('remove failed');
			});
			throw new Error('mount failed');
		}, unmount);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('failed');
		expect(unmount).not.toHaveBeenCalled();
		expect(host.querySelector('div')?.isConnected).toBe(true);
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [
				expect.objectContaining({
					code: 'MAKOO_MOUNT_FAILED',
					cause: expect.objectContaining({ message: 'mount failed' })
				}),
				expect.objectContaining({
					code: 'MAKOO_CONTAINER_REMOVE_FAILED',
					cause: expect.objectContaining({ message: 'remove failed' })
				})
			]
		});
		expect(console.error).toHaveBeenCalledWith(panel.lastError);
		// Restarting skips the locked element instead of throwing CLOSED.
		panel.start();
		expect(panel.status).toBe('waiting');
	});

	it('allows an explicit restart after an ordinary mount failure whose cleanup succeeded', async () => {
		hostElement();
		let fail = true;
		const unmount = vi.fn(async () => {});
		const core = createMakoo();
		const plainAdapter = adapter(() => {
			if (fail) throw new Error('mount failed');
			return 'handle';
		}, unmount);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('failed');
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_MOUNT_FAILED',
			cause: expect.objectContaining({ message: 'mount failed' })
		});
		expect(panel.lastError?.errors).toBeUndefined();
		expect(unmount).not.toHaveBeenCalled();
		fail = false;
		panel.start();
		expect(panel.status).toBe('mounted');
		expect(panel.lastError).toBeUndefined();
	});

	it('leaves other features running when one injection cleanup fails', async () => {
		const button = document.createElement('button');
		button.className = 'play';
		document.body.append(button, hostElement());
		const callback = vi.fn();
		const core = createMakoo();
		const plainAdapter = adapter(
			() => 'handle',
			async () => {
				throw new Error('unmount failed');
			}
		);
		core.apply([
			listen({ name: 'play', listenAt: '.play', type: 'click', callback }),
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(core.listener('play'), panel);
		panel.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('failed');
		expect(panel.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		button.click();
		expect(callback).toHaveBeenCalledOnce();
		expect(core.listener('play').status).toBe('bound');
	});

	it('keeps a removed injection from affecting a same-name replacement', async () => {
		const host = hostElement();
		const core = createMakoo();
		const plainAdapter = adapter(() => 'handle');
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const previous = componentOf(core, 'panel');
		const seen: string[] = [];
		previous.subscribe(() => seen.push(previous.status));
		previous.remove();
		await vi.advanceTimersByTimeAsync(0);
		await vi.waitFor(() => expect(previous.status).toBe('idle'), { interval: 1 });
		seen.length = 0;
		expect(() => core.injection('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const replacement = componentOf(core, 'panel');
		handles.push(replacement);
		expect(replacement).not.toBe(previous);
		replacement.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(seen).toEqual([]);
		expect(replacement.status).toBe('idle');
		expect(() => previous.start()).toThrow(/was removed/);
		previous.remove();
		previous.stop();
		expect(core.injection('panel')).toBe(replacement);
		expect(host.querySelector('div')).toBeNull();
	});

	it('shares listener cleanup and restarts only when the latest intent says to', async () => {
		const button = document.createElement('button');
		button.className = 'host';
		document.body.append(button);
		const callback = vi.fn();
		const core = createMakoo();
		core.apply([listen({ name: 'play', listenAt: '.host', type: 'click', callback })]);
		const play = core.listener('play');
		handles.push(play);
		let mode: 'restart' | 'cancel' = 'cancel';
		let handled = false;
		const unbind = vi.spyOn(button, 'removeEventListener').mockImplementation(function (
			this: Element,
			type,
			listener,
			options
		) {
			if (!handled) {
				handled = true;
				play.start();
				if (mode === 'cancel') play.stop();
			}
			return EventTarget.prototype.removeEventListener.call(this, type, listener, options);
		});
		play.stop();
		play.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(core.listener('play').status).toBe('idle');
		button.click();
		expect(callback).not.toHaveBeenCalled();
		const callsAfterStop = unbind.mock.calls.length;
		play.stop();
		expect(unbind.mock.calls.length).toBe(callsAfterStop);
		handled = false;
		mode = 'restart';
		play.start();
		play.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(core.listener('play').status).toBe('bound');
		button.click();
		expect(callback).toHaveBeenCalledOnce();
	});

	it('locks the target after an unbind failure and skips it on restart', async () => {
		const button = document.createElement('button');
		button.className = 'host';
		document.body.append(button);
		const callback = vi.fn();
		const core = createMakoo();
		core.apply([
			listen({
				name: 'play',
				listenAt: '.host',
				type: 'click',
				callback,
				reinject: true
			})
		]);
		const play = core.listener('play');
		handles.push(play);
		const add = vi.spyOn(button, 'addEventListener');
		vi.spyOn(button, 'removeEventListener').mockImplementation(() => {
			throw new Error('unbind failed');
		});
		button.remove();
		await vi.advanceTimersByTimeAsync(0);
		expect(play.status).toBe('failed');
		expect(play.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_LISTENER_UNBIND_FAILED' })]
		});
		expect(console.error).toHaveBeenCalledWith(play.lastError);
		// A cleanup-failed injection can restart; the residue-locked element is skipped
		play.start();
		expect(play.status).toBe('waiting');
		expect(play.lastError).toBeUndefined();
		document.body.append(button);
		await vi.advanceTimersByTimeAsync(0);
		expect(play.status).toBe('waiting');
		button.click();
		// The unbind failed, so the stale handler is still on the element (the residue) —
		// but the lock prevented re-binding: no addEventListener since the spy was attached
		expect(callback).toHaveBeenCalledOnce();
		expect(add).not.toHaveBeenCalled();
		play.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(play.status).toBe('idle');
	});

	it('voids a start issued during unbind when that unbind then fails', async () => {
		const button = document.createElement('button');
		button.className = 'host';
		document.body.append(button);
		const core = createMakoo();
		core.apply([
			listen({
				name: 'play',
				listenAt: '.host',
				type: 'click',
				callback() {},
				reinject: true
			})
		]);
		const play = core.listener('play');
		handles.push(play);
		const add = vi.spyOn(button, 'addEventListener');
		vi.spyOn(button, 'removeEventListener').mockImplementation(() => {
			play.start();
			throw new Error('unbind failed');
		});
		button.remove();
		await vi.advanceTimersByTimeAsync(0);
		// The start was deferred mid-teardown, then voided by the cleanup failure: stays failed
		expect(play.status).toBe('failed');
		expect(play.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		document.body.append(button);
		await vi.advanceTimersByTimeAsync(0);
		expect(play.status).toBe('failed');
		expect(add).not.toHaveBeenCalled();
	});

	it('does not overwrite a restarted round with the previous round cleanup failure', async () => {
		const badge = document.createElement('span');
		badge.className = 'badge';
		document.body.append(badge);
		const core = createMakoo();
		const throwing = adapter(
			() => 'h',
			async () => {
				throw new Error('unmount failed');
			}
		);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: throwing, component: {} })
		]);
		const badges = core.injection('badges');
		if (badges.kind !== 'component-each') throw new Error('Expected component-each');
		handles.push(badges);
		await vi.advanceTimersByTimeAsync(0);
		let restarted = false;
		core.observe((notice) => {
			if (restarted || notice.type !== 'diagnostic') return;
			restarted = true;
			badges.stop();
			badges.start();
		});
		badge.remove();
		await vi.advanceTimersByTimeAsync(0);
		// The restart issued inside the diagnostic cannot overtake the settling round:
		// the group stays failed with its own cleanup failure instead of collecting
		// under an error that belongs to the previous round.
		expect(restarted).toBe(true);
		expect(badges.status).toBe('failed');
		expect(badges.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		// Depth bookkeeping returned to zero: a direct start() runs inline, not deferred
		badges.start();
		expect(badges.lastError).toBeUndefined();
		expect(badges.status).toBe('collecting');
	});

	it('keeps a removed listener from affecting a same-name replacement', async () => {
		const button = document.createElement('button');
		button.className = 'host';
		document.body.append(button);
		const core = createMakoo();
		core.apply([listen({ name: 'play', listenAt: '.host', type: 'click', callback() {} })]);
		const previous = core.listener('play');
		const seen: string[] = [];
		previous.subscribe(() => seen.push(previous.status));
		previous.remove();
		await vi.advanceTimersByTimeAsync(0);
		await vi.waitFor(() => expect(previous.status).toBe('idle'), { interval: 1 });
		seen.length = 0;
		expect(() => core.listener('play')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		core.apply([listen({ name: 'play', listenAt: '.host', type: 'click', callback() {} })]);
		const replacement = core.listener('play');
		handles.push(replacement);
		replacement.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(seen).toEqual([]);
		expect(() => previous.start()).toThrow(/was removed/);
		previous.remove();
		expect(core.listener('play')).toBe(replacement);
	});
});
