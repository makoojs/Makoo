import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	type AdapterMountParams,
	type ComponentInjection,
	createMakoo,
	inject,
	type ListenerDeclaration,
	type ListenerInjection,
	type ListenerView,
	listen,
	type MountAdapter
} from '../src';

describe('attached host listeners', () => {
	const controls: Array<ComponentInjection | ListenerInjection> = [];
	function element(selector: string): HTMLElement {
		const target = document.querySelector<HTMLElement>(selector);
		if (!target) throw new Error(`Missing test element: ${selector}`);
		return target;
	}
	function componentOf(core: ReturnType<typeof createMakoo>, name: string): ComponentInjection {
		const found = core.injection(name);
		if (found.kind !== 'component') throw new Error(`Expected component "${name}"`);
		return found;
	}
	function listenerOf(panel: ComponentInjection, name: string): ListenerView {
		const view = panel.attachedListeners[name];
		if (!view) throw new Error(`Missing attached listener "${name}"`);
		return view;
	}
	function isComponentInjection(
		injection: AdapterMountParams['injection']
	): injection is ComponentInjection {
		return injection.kind === 'component';
	}
	function setup(listeners: readonly ListenerDeclaration[], reinject = false) {
		const core = createMakoo();
		let panel!: ComponentInjection;
		const mount = vi.fn(async ({ injection }: AdapterMountParams) => {
			if (!isComponentInjection(injection)) return;
			panel = injection;
		});
		const unmount = vi.fn(async () => {});
		const plainAdapter: MountAdapter = { mount, unmount };
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {},
				listeners,
				reinject
			})
		]);
		panel = componentOf(core, 'panel');
		controls.push(panel);
		return { core, panel, mount, unmount, adapter: plainAdapter };
	}
	function child(name = 'play', callback = vi.fn(), timeout = 50) {
		return listen({ name, listenAt: `#${name}`, type: 'click', callback, timeout });
	}

	beforeEach(() => {
		document.body.innerHTML =
			'<section id="host"></section><button id="play"></button><button id="pause"></button>';
		vi.useFakeTimers();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	afterEach(async () => {
		for (const control of controls.splice(0)) control.remove();
		await vi.advanceTimersByTimeAsync(0);
		vi.restoreAllMocks();
		vi.useRealTimers();
		document.body.replaceChildren();
	});

	it('treats inherited object members as missing listeners', () => {
		const { panel } = setup([child('play')]);

		expect(panel.attachedListeners.constructor).toBeUndefined();
		expect(panel.attachedListeners.toString).toBeUndefined();
		expect(panel.attachedListeners.hasOwnProperty).toBeUndefined();
	});

	it('keeps a listener named __proto__ enumerable and does not pollute lookups', () => {
		const { panel } = setup([child('__proto__')]);

		expect(Object.keys(panel.attachedListeners)).toEqual(['__proto__']);
		expect(panel.attachedListeners.__proto__).toBeDefined();
		expect(panel.attachedListeners.status).toBeUndefined();
		expect(panel.attachedListeners.subscribe).toBeUndefined();
	});

	it('starts attached listeners only after mount resolves', async () => {
		const callback = vi.fn();
		let resolveMount: (handle: unknown) => void = () => {};
		const plainAdapter: MountAdapter = {
			mount: () =>
				new Promise((resolve) => {
					resolveMount = resolve;
				}),
			unmount: async () => {}
		};
		const core = createMakoo();
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {},
				listeners: [child('play', callback)]
			})
		]);
		const panel = componentOf(core, 'panel');
		controls.push(panel);
		const state = listenerOf(panel, 'play');

		expect(state.status).toBe('idle');
		element('#play').click();
		expect(callback).not.toHaveBeenCalled();

		resolveMount('handle');
		await vi.waitFor(() => expect(state.status).toBe('bound'), { interval: 1 });
		element('#play').click();
		expect(callback).toHaveBeenCalledOnce();
	});

	it('does not start attached listeners when mount rejects', async () => {
		const callback = vi.fn();
		let rejectMount: (cause: Error) => void = () => {};
		const plainAdapter: MountAdapter = {
			mount: () =>
				new Promise((_, reject) => {
					rejectMount = reject;
				}),
			unmount: async () => {}
		};
		const core = createMakoo();
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {},
				listeners: [child('play', callback)]
			})
		]);
		const panel = componentOf(core, 'panel');
		controls.push(panel);
		const state = listenerOf(panel, 'play');

		expect(state.status).toBe('idle');
		rejectMount(new Error('mount failed'));
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		element('#play').click();

		expect(callback).not.toHaveBeenCalled();
		expect(state.status).toBe('idle');
	});

	it('does not start attached listeners when stopped during mount', async () => {
		const callback = vi.fn();
		let resolveMount: (handle: unknown) => void = () => {};
		const plainAdapter: MountAdapter = {
			mount: () =>
				new Promise((resolve) => {
					resolveMount = resolve;
				}),
			unmount: async () => {}
		};
		const core = createMakoo();
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {},
				listeners: [child('play', callback)]
			})
		]);
		const panel = componentOf(core, 'panel');
		controls.push(panel);
		const state = listenerOf(panel, 'play');
		panel.stop();
		expect(panel.status).toBe('stopping');

		resolveMount('handle');
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		element('#play').click();
		expect(callback).not.toHaveBeenCalled();
		expect(state.status).toBe('idle');
	});

	it('keeps late child diagnostics and old controls isolated from a replacement with the same name', async () => {
		let rejectHandler!: (error: Error) => void;
		const callback = vi.fn(
			() =>
				new Promise<void>((_resolve, reject) => {
					rejectHandler = reject;
				})
		);
		const { core, panel, adapter: plainAdapter } = setup([child('play', callback)]);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const oldState = listenerOf(panel, 'play');
		await vi.waitFor(() => expect(oldState.status).toBe('bound'), { interval: 1 });
		element('#play').click();
		panel.remove();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		const replacementCallback = vi.fn();
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {},
				listeners: [child('play', replacementCallback)]
			})
		]);
		const replacement = componentOf(core, 'panel');
		controls.push(replacement);
		await vi.waitFor(() => expect(replacement.status).toBe('mounted'), { interval: 1 });
		const newState = listenerOf(replacement, 'play');
		await vi.waitFor(() => expect(newState.status).toBe('bound'), { interval: 1 });
		const snapshot = newState.status;
		expect(newState).not.toBe(oldState);
		const cause = new Error('late business failure');
		rejectHandler(cause);
		await Promise.resolve();
		panel.stop();
		element('#play').click();
		expect(callback).toHaveBeenCalledOnce();
		expect(replacementCallback).toHaveBeenCalledOnce();
		expect(newState.status).toBe(snapshot);
		expect(oldState.status).toBe('idle');
		expect(replacement.lastError).toBeUndefined();
		expect(console.error).toHaveBeenCalledWith(expect.objectContaining({ cause }));
	});

	it('stops local recovery immediately when a waiting subscriber stops the parent', async () => {
		const { panel } = setup([child()], true);
		const state = listenerOf(panel, 'play');
		let stopped = false;
		const unsubscribe = state.subscribe(() => {
			if (state.status === 'waiting') {
				stopped = true;
				panel.stop();
			}
		});
		element('#play').remove();
		await vi.advanceTimersByTimeAsync(0);
		const replacement = document.createElement('button');
		replacement.id = 'play';
		const bind = vi.spyOn(replacement, 'addEventListener');
		document.body.append(replacement);
		await vi.advanceTimersByTimeAsync(0);
		expect(bind).not.toHaveBeenCalled();
		expect(stopped).toBe(true);
		expect(panel.status).toBe('idle');
		expect(state.status).toBe('idle');
		unsubscribe();
	});

	it('does not apply an old child failure to a parent restarted by a state subscriber', async () => {
		const { panel, mount } = setup([child('missing')], true);
		const state = listenerOf(panel, 'missing');
		const unsubscribe = state.subscribe(() => {
			if (state.status !== 'failed') return;
			const button = document.createElement('button');
			button.id = 'missing';
			document.body.append(button);
			panel.stop();
			panel.start();
		});
		await vi.advanceTimersByTimeAsync(50);
		await vi.waitFor(
			() => expect([mount.mock.calls.length, panel.status]).toEqual([2, 'mounted']),
			{ interval: 1 }
		);
		expect(mount).toHaveBeenCalledTimes(2);
		expect(panel.status).toBe('mounted');
		expect(state.status).toBe('bound');
		expect(panel.lastError).toBeUndefined();
		expect(state.lastError).toBeUndefined();
		unsubscribe();
	});

	it('keeps accepted child declarations fixed when the original inputs change', async () => {
		const callback = vi.fn();
		const input = { name: 'play', listenAt: '#play', type: 'click', callback };
		const listeners = [listen(input)];
		const { panel } = setup(listeners);
		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		Object.assign(listeners[0], { listenAt: '#pause', callback: vi.fn() });
		listeners.push(child('extra'));
		panel.start();
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		element('#play').click();
		expect(callback).toHaveBeenCalledOnce();
		expect(panel.attachedListeners.extra).toBeUndefined();
	});

	it('uses the default 15 second child search budget', async () => {
		const { panel } = setup([
			listen({ name: 'missing', listenAt: '#missing', type: 'click', callback() {} })
		]);
		await vi.advanceTimersByTimeAsync(14999);
		expect(listenerOf(panel, 'missing').status).toBe('waiting');
		await vi.advanceTimersByTimeAsync(1);
		expect(panel.status).toBe('failed');
		expect(listenerOf(panel, 'missing').status).toBe('failed');
		expect(listenerOf(panel, 'missing').lastError?.code).toBe('MAKOO_TARGET_WAIT_TIMEOUT');
	});

	it('keeps child views stable across overall reinjection and replaces cancelled bindings', async () => {
		const callback = vi.fn();
		const { panel, mount, unmount } = setup([child('play', callback), child('pause')], true);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const state = listenerOf(panel, 'play');
		const notify = vi.fn();
		const unsubscribe = state.subscribe(notify);
		const oldHost = element('#host');
		oldHost.remove();
		await vi.waitFor(() => expect(panel.status).toBe('waiting'), {
			interval: 1
		});
		expect(unmount).toHaveBeenCalledOnce();
		expect(panel.status).toBe('waiting');
		expect(state.status).toBe('idle');
		const button = element('#play');
		button.click();
		expect(callback).not.toHaveBeenCalled();
		document.body.append(oldHost);
		await vi.advanceTimersByTimeAsync(0);
		expect(mount).toHaveBeenCalledTimes(2);
		expect(listenerOf(panel, 'play')).toBe(state);
		expect(state.status).toBe('bound');
		button.click();
		expect(callback).toHaveBeenCalledOnce();
		expect(notify).toHaveBeenCalledTimes(3);
		unsubscribe();
	});

	it.each([
		'stop',
		'remove',
		'host-detach'
	] as const)('cancels queued child discovery on parent %s', async (action) => {
		const callback = vi.fn();
		const { panel } = setup([child('missing', callback)], true);
		const button = document.createElement('button');
		button.id = 'missing';
		const bind = vi.spyOn(button, 'addEventListener');
		document.body.append(button);
		if (action === 'host-detach') element('#host').remove();
		else panel[action]();
		await vi.advanceTimersByTimeAsync(0);
		button.click();
		expect(bind).not.toHaveBeenCalled();
		expect(callback).not.toHaveBeenCalled();
		expect(listenerOf(panel, 'missing').status).toBe('idle');
	});

	it.each([
		'stop',
		'remove',
		'detach',
		'throw'
	] as const)('does not start children after mount is interrupted by %s', async (action) => {
		const core = createMakoo();
		const bind = vi.spyOn(element('#play'), 'addEventListener');
		let panel!: ComponentInjection;
		const plainAdapter: MountAdapter = {
			async mount({ injection }) {
				if (!isComponentInjection(injection)) return;
				panel = injection;
				if (action === 'throw') throw new Error('mount failed');
				if (action === 'detach') element('#host').remove();
				else injection[action]();
			},
			async unmount() {}
		};
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {},
				listeners: [child()]
			})
		]);
		controls.push(panel);
		await vi.advanceTimersByTimeAsync(0);
		expect(bind).not.toHaveBeenCalled();
		expect(listenerOf(panel, 'play').status).toBe('idle');
	});

	it('isolates child names from other parents and the top-level namespace', async () => {
		const callback = vi.fn();
		const { core, panel, adapter: plainAdapter } = setup([child('play', callback)]);
		core.apply([
			child('play', callback),
			inject({
				name: 'other',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {},
				listeners: [child('play', callback)]
			})
		]);
		const other = componentOf(core, 'other');
		controls.push(core.listener('play'), other);
		await vi.waitFor(
			() => expect([panel.status, other.status]).toEqual(['mounted', 'mounted']),
			{ interval: 1 }
		);
		expect(listenerOf(panel, 'play')).not.toBe(core.listener('play'));
		element('#play').click();
		expect(callback).toHaveBeenCalledTimes(3);
	});

	it.each([
		'throw',
		'reject'
	] as const)('reports business %s without replacing the snapshot or failing the parent', async (failure) => {
		const cause = new Error('business handler failed');
		const callback = vi.fn(() => {
			if (failure === 'throw') throw cause;
			return Promise.reject(cause);
		});
		const { panel, unmount } = setup([child('play', callback)]);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const state = listenerOf(panel, 'play');
		await vi.waitFor(() => expect(state.status).toBe('bound'), { interval: 1 });
		const snapshot = state.status;
		const notify = vi.fn();
		const unsubscribe = state.subscribe(notify);
		element('#play').click();
		await Promise.resolve();
		expect(console.error).toHaveBeenCalledWith(expect.objectContaining({ cause }));
		expect(state.status).toBe(snapshot);
		expect(notify).not.toHaveBeenCalled();
		expect(panel.status).toBe('mounted');
		expect(unmount).not.toHaveBeenCalled();
		unsubscribe();
	});

	it('uses a fresh recovery budget without resetting it on unrelated DOM changes', async () => {
		const { panel } = setup([child()], true);
		await vi.advanceTimersByTimeAsync(40);
		element('#play').remove();
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(40);
		expect(listenerOf(panel, 'play').status).toBe('waiting');
		document.body.append(document.createElement('aside'));
		await vi.advanceTimersByTimeAsync(10);
		expect(panel.status).toBe('failed');
		expect(listenerOf(panel, 'play').status).toBe('failed');
	});

	it('keeps a child idle when its target disappears in the same turn the parent stops', async () => {
		const { panel } = setup([child(), child('pause')]);
		element('#pause').remove();
		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		expect(panel.status).toBe('idle');
		expect(listenerOf(panel, 'pause').status).toBe('idle');
	});

	it('fails the parent when a child loses its target and its unbind also fails', async () => {
		const { panel, mount, unmount } = setup([child()]);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const play = element('#play');
		const cause = new Error('cannot unbind');
		vi.spyOn(play, 'removeEventListener').mockImplementation(() => {
			throw cause;
		});
		play.remove();
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(listenerOf(panel, 'play').status).toBe('failed');
		expect(listenerOf(panel, 'play').lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_LISTENER_UNBIND_FAILED', cause })]
		});
		expect(unmount).toHaveBeenCalledOnce();
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: expect.arrayContaining([
				expect.objectContaining({
					code: 'MAKOO_LISTENER_UNBIND_FAILED',
					cause
				})
			])
		});
		expect(console.error).toHaveBeenCalledTimes(1);
		expect(console.error).toHaveBeenCalledWith(
			expect.objectContaining({ code: 'MAKOO_INJECTION_CLEANUP_FAILED' })
		);

		// The component target is locked after the cleanup failure (listener target lock is checked below).
		document.body.append(play);
		panel.start();
		expect(panel.status).toBe('waiting');
		expect(mount).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(15_000);
		expect(panel.status).toBe('failed');
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_TARGET_WAIT_TIMEOUT',
			message:
				'Timed out waiting for target "#host" of "panel" (1 matching element skipped: locked after a failed cleanup)',
			details: expect.objectContaining({ lockedSkipped: 1 })
		});
	});

	it.each([
		false,
		true
	])('aggregates listener and unmount cleanup failures when the host leaves with reinject=%s', async (reinject) => {
		const { panel, mount, unmount } = setup([child()], reinject);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const play = element('#play');
		const unbindCause = new Error('cannot unbind');
		const unmountCause = new Error('cannot unmount');
		vi.spyOn(play, 'removeEventListener').mockImplementation(() => {
			throw unbindCause;
		});
		unmount.mockImplementation(async () => {
			throw unmountCause;
		});

		const host = element('#host');
		host.remove();
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });

		expect(panel.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		expect(panel.lastError?.errors).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					code: 'MAKOO_LISTENER_UNBIND_FAILED',
					cause: unbindCause
				}),
				expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED', cause: unmountCause })
			])
		);
		expect(unmount).toHaveBeenCalledOnce();
		if (reinject) {
			document.body.append(host);
			await vi.advanceTimersByTimeAsync(0);
			expect(mount).toHaveBeenCalledOnce();
		}
	});

	it('locks the host and the listener target when attached listener cleanup fails during host leave', async () => {
		const { panel, mount } = setup([child()]);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const play = element('#play');
		const host = element('#host');
		const cause = new Error('cannot unbind');
		vi.spyOn(play, 'removeEventListener').mockImplementation(() => {
			throw cause;
		});

		host.remove();
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		expect(panel.lastError?.errors).toEqual([
			expect.objectContaining({ code: 'MAKOO_LISTENER_UNBIND_FAILED', cause })
		]);

		document.body.append(host);
		panel.start();
		expect(panel.status).toBe('waiting');
		expect(mount).toHaveBeenCalledTimes(1);

		const freshHost = document.createElement('section');
		freshHost.id = 'host';
		document.body.append(freshHost);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(mount).toHaveBeenCalledTimes(2);
		expect(listenerOf(panel, 'play').status).toBe('waiting');

		await vi.advanceTimersByTimeAsync(50);
		expect(panel.status).toBe('failed');
		expect(panel.lastError?.code).toBe('MAKOO_ATTACHED_LISTENER_FAILED');
		expect(listenerOf(panel, 'play').lastError).toMatchObject({
			code: 'MAKOO_TARGET_WAIT_TIMEOUT',
			message:
				'Timed out waiting for target "#play" of "play" (1 matching element skipped: locked after a failed cleanup)',
			details: expect.objectContaining({ lockedSkipped: 1 })
		});
	});

	it('notifies the component and attached listeners as their scopes settle', async () => {
		const { panel } = setup([child()]);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const order: string[] = [];
		panel.subscribe(() => order.push('component'));
		listenerOf(panel, 'play').subscribe(() => order.push('attached'));

		panel.stop();

		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		expect(order).toEqual(['component', 'attached', 'attached', 'component']);
	});

	it('unbinds attached listeners before unmounting the component', async () => {
		const order: string[] = [];
		const play = element('#play');
		const remove = play.removeEventListener.bind(play);
		vi.spyOn(play, 'removeEventListener').mockImplementation((...args) => {
			order.push('unbind');
			return remove(...args);
		});
		const { panel, unmount } = setup([child()]);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		unmount.mockImplementation(async () => {
			order.push('unmount');
		});
		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		expect(order).toEqual(['unbind', 'unmount']);
	});

	it('ends attached listeners before an asynchronous unmount settles', async () => {
		const { panel, unmount } = setup([child()]);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		let settleUnmount = () => {};
		let unmountStarted = false;
		unmount.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					settleUnmount = resolve;
					unmountStarted = true;
				})
		);
		panel.stop();
		expect(panel.status).toBe('stopping');
		expect(listenerOf(panel, 'play').status).toBe('stopping');
		await vi.advanceTimersByTimeAsync(0);
		expect(unmountStarted).toBe(true);
		expect(listenerOf(panel, 'play').status).toBe('idle');
		settleUnmount();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		expect(listenerOf(panel, 'play').status).toBe('idle');
	});

	it('still unmounts and cleans up siblings when one attached listener unbind fails on stop', async () => {
		const callback = vi.fn();
		const { panel, unmount } = setup([child(), child('pause', callback)], true);
		const play = element('#play');
		const pause = element('#pause');
		const cause = new Error('cannot unbind');
		vi.spyOn(play, 'removeEventListener').mockImplementation(() => {
			throw cause;
		});
		const removePause = vi.spyOn(pause, 'removeEventListener');
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.status).toBe('failed');
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: expect.arrayContaining([expect.objectContaining({ cause })])
		});
		pause.click();
		expect(callback).not.toHaveBeenCalled();
		expect(removePause).toHaveBeenCalled();
		expect(unmount).toHaveBeenCalledOnce();
		expect(element('#host').children).toHaveLength(0);
	});

	it('preserves failed listener status and lastError across component stop until next mount', async () => {
		const { panel } = setup([child('missing')]);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const missing = listenerOf(panel, 'missing');
		await vi.advanceTimersByTimeAsync(50);
		expect(panel.status).toBe('failed');
		expect(missing.status).toBe('failed');
		expect(missing.lastError?.code).toBe('MAKOO_TARGET_WAIT_TIMEOUT');

		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		expect(panel.status).toBe('idle');
		expect(missing.status).toBe('failed');
		expect(missing.lastError?.code).toBe('MAKOO_TARGET_WAIT_TIMEOUT');

		const btn = document.createElement('button');
		btn.id = 'missing';
		document.body.append(btn);
		panel.start();
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(missing.status).toBe('bound');
		expect(missing.lastError).toBeUndefined();
	});

	it('names the listener when its state subscriber fails', async () => {
		const { panel } = setup([child()]);
		const subscriberError = new Error('child subscriber failed');
		const listener = listenerOf(panel, 'play');
		const seen: string[] = [];
		listener.subscribe(() => {
			throw subscriberError;
		});
		listener.subscribe(() => {
			seen.push(listener.status);
		});
		element('#play').remove();
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(listener.status).toBe('failed');
		expect(seen).toContain('failed');
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_ATTACHED_LISTENER_FAILED'
		});
		expect(console.error).toHaveBeenCalledWith(
			expect.objectContaining({
				code: 'MAKOO_STATE_SUBSCRIBER_FAILED',
				cause: subscriberError,
				message: expect.stringContaining('"play" in "panel"')
			})
		);
	});

	it('keeps the component mounted while a child waits and recovers only the missing child', async () => {
		const callback = vi.fn();
		const pauseCallback = vi.fn();
		const { panel, mount, unmount } = setup(
			[child('play', callback), child('missing'), child('pause', pauseCallback)],
			true
		);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const pauseSnapshot = listenerOf(panel, 'pause').status;
		const state = listenerOf(panel, 'play');
		const bound = state.status;
		expect(panel.status).toBe('mounted');
		expect(listenerOf(panel, 'missing').status).toBe('waiting');
		const oldButton = element('#play');
		oldButton.remove();
		await vi.advanceTimersByTimeAsync(0);
		expect(state.status).toBe('waiting');
		expect(state.status).not.toBe(bound);
		oldButton.click();
		expect(callback).not.toHaveBeenCalled();
		const replacement = document.createElement('button');
		replacement.id = 'play';
		document.body.append(replacement);
		await vi.advanceTimersByTimeAsync(0);
		expect(listenerOf(panel, 'play')).toBe(state);
		expect(state.status).toBe('bound');
		replacement.click();
		expect(callback).toHaveBeenCalledOnce();
		expect(mount).toHaveBeenCalledOnce();
		expect(unmount).not.toHaveBeenCalled();
		expect(listenerOf(panel, 'pause').status).toBe(pauseSnapshot);
		element('#pause').click();
		expect(pauseCallback).toHaveBeenCalledOnce();
	});

	it.each([
		'initial-timeout',
		'recovery-timeout',
		'detached',
		'bind-failed'
	])('ends the injection on child %s with named diagnostics', async (failure) => {
		const cause = new Error('native bind failed');
		if (failure === 'bind-failed')
			vi.spyOn(element('#play'), 'addEventListener').mockImplementation(() => {
				throw cause;
			});
		const name = failure === 'initial-timeout' ? 'missing' : 'play';
		const { panel, mount, unmount } = setup([child(name)], failure !== 'detached');
		if (failure === 'recovery-timeout' || failure === 'detached') {
			element('#play').remove();
			await vi.advanceTimersByTimeAsync(0);
		}
		if (failure.endsWith('timeout')) await vi.advanceTimersByTimeAsync(50);
		await vi.waitFor(() => expect(panel.status).toBe('failed'), {
			interval: 1
		});
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_ATTACHED_LISTENER_FAILED',
			message: expect.stringContaining(name)
		});
		expect(panel.lastError?.message).toContain('panel');
		expect(listenerOf(panel, name).status).toBe('failed');
		if (failure === 'bind-failed') {
			expect(panel.lastError?.cause).toMatchObject({
				code: 'MAKOO_LISTENER_BIND_FAILED',
				cause
			});
		}
		expect(unmount).toHaveBeenCalledOnce();
		expect(element('#host').children).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(15000);
		expect(mount).toHaveBeenCalledOnce();
	});

	it.each([
		['duplicate', 'MAKOO_INJECTION_NAME_CONFLICT', 'listeners[1]'],
		['override', 'MAKOO_DECLARATION_INVALID', 'listeners[0].reinject']
	])('rejects %s before starting any declaration', (invalid, code, path) => {
		const core = createMakoo();
		const mount = vi.fn();
		const plainAdapter: MountAdapter = {
			mount: async (params) => mount(params),
			unmount: async () => {}
		};
		const attached = listen({
			name: 'play',
			listenAt: '#play',
			type: 'click',
			callback() {},
			...(invalid === 'override' ? { reinject: true } : {})
		});
		expect(() =>
			core.apply([
				inject({ name: 'first', injectAt: '#host', adapter: plainAdapter, component: {} }),
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: plainAdapter,
					component: {},
					listeners: invalid === 'duplicate' ? [attached, attached] : [attached]
				})
			])
		).toThrow(
			expect.objectContaining({
				code,
				message: expect.stringContaining(path)
			})
		);
		expect(mount).not.toHaveBeenCalled();
		expect(() => core.injection('first')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
	});

	it('uses the same selector validation message for injectAt and listenAt', () => {
		const core = createMakoo();
		const plainAdapter: MountAdapter = { async mount() {}, unmount: async () => {} };
		const invalidSelector = '[';

		expect(() =>
			core.apply([
				inject({
					name: 'bad-inject',
					injectAt: invalidSelector,
					adapter: plainAdapter,
					component: {}
				})
			])
		).toThrow(
			expect.objectContaining({
				code: 'MAKOO_DECLARATION_INVALID',
				message: 'injectAt: Expected a valid CSS selector, got "["'
			})
		);
		expect(() =>
			core.apply([
				inject({
					name: 'bad-attached-listener',
					injectAt: '#host',
					adapter: plainAdapter,
					component: {},
					listeners: [
						listen({
							name: 'play',
							listenAt: invalidSelector,
							type: 'click',
							callback() {}
						})
					]
				})
			])
		).toThrow(
			expect.objectContaining({
				code: 'MAKOO_DECLARATION_INVALID',
				message: 'listeners[0].listenAt: Expected a valid CSS selector, got "["'
			})
		);
		expect(() =>
			core.apply([
				listen({
					name: 'bad-listener',
					listenAt: invalidSelector,
					type: 'click',
					callback() {}
				})
			])
		).toThrow(
			expect.objectContaining({
				code: 'MAKOO_DECLARATION_INVALID',
				message: 'listenAt: Expected a valid CSS selector, got "["'
			})
		);
	});

	it('exposes stable readonly listener state during mount and binds only after mount resolves', async () => {
		const core = createMakoo();
		const callback = vi.fn();
		const button = element('#play');
		let panel!: ComponentInjection;
		let state!: ListenerView;
		const plainAdapter: MountAdapter = {
			async mount({ injection }) {
				if (!isComponentInjection(injection)) return;
				panel = injection;
				state = listenerOf(injection, 'play');
				expect(state.status).toBe('idle');
				button.click();
				expect(callback).not.toHaveBeenCalled();
			},
			async unmount() {}
		};
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {},
				listeners: [listen({ name: 'play', listenAt: '#play', type: 'click', callback })]
			})
		]);
		controls.push(panel);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(Object.keys(panel.attachedListeners)).toEqual(['play']);
		expect(state.status).toBe('bound');
		expect(Object.keys(state).sort()).toEqual(['lastError', 'status', 'subscribe']);
		expect(panel.attachedListeners.play).toBe(state);
		expect(panel.attachedListeners.missing).toBeUndefined();
		expect(() => core.listener('play')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		button.click();
		expect(callback).toHaveBeenCalledOnce();
		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		button.click();
		expect(callback).toHaveBeenCalledOnce();
	});

	it('reports attached listener callback errors as diagnostic only without setting lastError', async () => {
		const core = createMakoo();
		const cause = new Error('handler exploded');
		const notices: unknown[] = [];
		core.observe((notice) => notices.push(notice));
		const plainAdapter: MountAdapter = {
			mount: async () => 'handle',
			unmount: async () => {}
		};
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {},
				listeners: [
					listen({
						name: 'play',
						listenAt: '#play',
						type: 'click',
						callback() {
							throw cause;
						}
					})
				]
			})
		]);
		const panel = componentOf(core, 'panel');
		controls.push(panel);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const play = listenerOf(panel, 'play');
		element('#play').click();
		expect(play.status).toBe('bound');
		expect(play.lastError).toBeUndefined();
		expect(panel.status).toBe('mounted');
		expect(panel.lastError).toBeUndefined();
		expect(notices).toEqual([
			expect.objectContaining({
				type: 'diagnostic',
				name: 'panel',
				error: expect.objectContaining({
					code: 'MAKOO_LISTENER_CALLBACK_FAILED',
					cause
				})
			})
		]);
		expect(console.error).toHaveBeenCalledWith(
			expect.objectContaining({ code: 'MAKOO_LISTENER_CALLBACK_FAILED', cause })
		);
	});
});
