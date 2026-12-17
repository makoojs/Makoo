import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
	AdapterMountParams,
	ComponentEachInjection,
	ComponentInjection,
	ListenerInjection,
	MountAdapter
} from '../src';
import { coreErrors, createMakoo, inject, listen } from '../src';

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
		mount: (params: Parameters<MountAdapter['mount']>[0]) => unknown,
		unmount: MountAdapter['unmount'] = async () => {}
	): MountAdapter {
		return { mount: async (params) => mount(params), unmount };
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

	it('records partial mount cleanup errors when a pending mount rejects during stop', async () => {
		const host = hostElement();
		const frameworkCleanup = new Error('framework cleanup failed');
		const mountCause = new Error('mount failed');
		const mountError = coreErrors.createRecorded('MAKOO_MOUNT_CLEANUP_FAILED', {
			details: { name: 'panel' },
			cause: mountCause,
			errors: [frameworkCleanup]
		});
		let rejectMount: (cause: unknown) => void = () => {};
		const mount = vi.fn(
			() =>
				new Promise((_, reject) => {
					rejectMount = reject;
				})
		);
		const core = createMakoo();
		const plainAdapter = adapter(mount);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);

		panel.stop();
		expect(panel.status).toBe('stopping');
		rejectMount(mountError);
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: expect.arrayContaining([
				expect.objectContaining({ code: 'MAKOO_MOUNT_FAILED', cause: mountCause }),
				frameworkCleanup
			])
		});
		expect(panel.lastError?.errors).toHaveLength(2);
		expect(host.children.length).toBe(0);

		panel.start();
		expect(panel.status).toBe('waiting');
		expect(mount).toHaveBeenCalledOnce();
	});

	it('rejects another injection start called during adapter.mount', async () => {
		hostElement();
		const core = createMakoo();
		let caught: unknown;
		const plainAdapter = adapter(() => {
			try {
				core.listener('play').start();
			} catch (error) {
				caught = error;
			}
			return 'handle';
		});
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} }),
			listen({ name: 'play', listenAt: '#host', type: 'click', callback() {} })
		]);
		const panel = componentOf(core, 'panel');
		const play = core.listener('play');
		handles.push(panel, play);
		await vi.advanceTimersByTimeAsync(0);
		expect(caught).toMatchObject({
			code: 'MAKOO_CALL_INSIDE_SCOPE_CALLBACK',
			category: 'control',
			details: { call: 'start' }
		});
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
	});

	it('rejects apply called during adapter.mount before registering the batch', async () => {
		hostElement();
		const core = createMakoo();
		let caught: unknown;
		const plainAdapter = adapter(() => {
			try {
				core.apply([
					listen({ name: 'play', listenAt: '#host', type: 'click', callback() {} })
				]);
			} catch (error) {
				caught = error;
			}
			return 'handle';
		});
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		await vi.advanceTimersByTimeAsync(0);
		expect(caught).toMatchObject({
			code: 'MAKOO_CALL_INSIDE_SCOPE_CALLBACK',
			category: 'control',
			details: { call: 'apply' }
		});
		expect(() => core.listener('play')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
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

	it.each([
		'restart',
		'cancel',
		'fail',
		'remove'
	] as const)('defers a start issued while an asynchronous unmount is pending: %s', async (mode) => {
		const host = hostElement();
		host.className = 'mount-target';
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
			inject({
				name: 'panel',
				injectAt: '.mount-target',
				adapter: plainAdapter,
				component: {}
			})
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		const statuses: string[] = [];
		panel.subscribe(() => statuses.push(panel.status));

		panel.stop();
		panel.start();
		if (mode === 'cancel') panel.stop();
		if (mode === 'remove') {
			panel.remove();
			expect(() => core.injection('panel')).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
		}
		expect(panel.status).toBe('stopping');
		expect(mount).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(0);
		expect(unmountStarted).toBe(true);

		if (mode === 'fail') {
			const nextHost = document.createElement('section');
			nextHost.className = 'mount-target';
			document.body.append(nextHost);
			settleUnmount.reject(new Error('unmount failed'));
		} else settleUnmount.resolve();
		await vi.advanceTimersByTimeAsync(0);
		const expected = {
			restart: 'mounted',
			cancel: 'idle',
			fail: 'mounted',
			remove: 'idle'
		} as const;
		expect(panel.status).toBe(expected[mode]);
		expect(statuses).toEqual(
			mode === 'restart' || mode === 'fail'
				? ['stopping', 'waiting', 'mounted']
				: ['stopping', expected[mode]]
		);
		expect(mount).toHaveBeenCalledTimes(mode === 'cancel' || mode === 'remove' ? 1 : 2);
		expect(document.querySelectorAll('.mount-target div')).toHaveLength(
			mode === 'cancel' || mode === 'remove' ? 0 : 1
		);
	});

	it('rejects a start inside adapter.unmount and still removes the container', async () => {
		const host = hostElement();
		const core = createMakoo();
		const mount = vi.fn(async () => 'handle');
		let caught: unknown;
		const unmount = vi.fn(async () => {
			try {
				componentOf(core, 'panel').start();
			} catch (error) {
				caught = error;
			}
		});
		const plainAdapter = adapter(mount, unmount);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const container = host.querySelector('div');
		panel.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(caught).toMatchObject({
			code: 'MAKOO_CALL_INSIDE_SCOPE_CALLBACK',
			category: 'control',
			details: { call: 'start' }
		});
		expect(unmount).toHaveBeenCalledOnce();
		expect(mount).toHaveBeenCalledOnce();
		expect(container?.isConnected).toBe(false);
		expect(panel.status).toBe('idle');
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
		// Restarting skips the residue-locked element and stays waiting.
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
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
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
