import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
	AdapterMountParams,
	ComponentInjection,
	ListenerInjection,
	MountAdapter
} from '../src';
import { createMakoo, inject, listen } from '../src';

describe('single component injection', () => {
	const handles: Array<ComponentInjection | ListenerInjection> = [];
	beforeEach(() => {
		document.body.replaceChildren();
		vi.useFakeTimers();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		for (const handle of handles.splice(0)) handle.remove();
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
		unmount: MountAdapter['unmount'] = () => {}
	): MountAdapter {
		return { name: 'plain', mount, unmount };
	}

	it('mounts into the first existing target and keeps props mutable', () => {
		const host = document.createElement('section');
		host.id = 'host';
		host.append(document.createTextNode('keep'));
		const extra = document.createElement('section');
		extra.id = 'host';
		document.body.append(host, extra);
		const component = { id: 'panel' };
		const props = { title: 'Hello', nested: { n: 1 } };
		let params: AdapterMountParams | undefined;
		const core = createMakoo();
		core.useAdapter(
			adapter((input) => {
				params = input;
				return { mounted: true };
			})
		);
		const declaration = inject({
			name: 'panel',
			injectAt: '#host',
			adapter: 'plain',
			component,
			props
		});
		core.apply([declaration]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		props.nested.n = 2;

		expect(params?.component).toBe(component);
		expect(params?.props).toBe(props);
		expect(params?.injection).toBe(panel);
		expect(Object.keys(panel).sort()).toEqual([
			'attachedListeners',
			'kind',
			'lastError',
			'name',
			'remove',
			'start',
			'status',
			'stop',
			'subscribe'
		]);
		expect(Object.keys(panel.attachedListeners)).toEqual([]);
		expect(params?.container.parentElement).toBe(host);
		expect(extra.querySelector('div')).toBeNull();
		expect(host.firstChild?.textContent).toBe('keep');
		expect(panel.status).toBe('mounted');
		expect(Object.isFrozen(props)).toBe(false);
		expect(Object.isFrozen(props.nested)).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('looks up a standalone listener from the component mount and rejects anything else', () => {
		document.body.innerHTML = '<section id="host"></section>';
		let params: AdapterMountParams | undefined;
		const core = createMakoo();
		core.useAdapter(
			adapter((input) => {
				params = input;
				return { mounted: true };
			})
		);
		const save = listen({ name: 'save', listenAt: '#host', type: 'click', callback() {} });
		core.apply([
			save,
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: 'plain',
				component: {},
				listeners: [
					listen({ name: 'play', listenAt: '#missing', type: 'click', callback() {} })
				]
			})
		]);
		handles.push(componentOf(core, 'panel'), core.listener('save'));
		expect(() => core.injection('save')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		expect(() => core.listener('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		const found = params?.listener('save');
		expect(found).toBe(core.listener('save'));
		for (const name of ['panel', 'play', 'missing']) {
			expect(() => params?.listener(name)).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
		}

		found?.remove();
		core.apply([save]);
		handles.push(core.listener('save'));
		const replacement = params?.listener('save');
		expect(replacement).toBe(core.listener('save'));
		expect(replacement).not.toBe(found);
	});

	it.each([0, false, null, undefined])('unmounts a falsy handle %s', (handle) => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const unmount = vi.fn();
		const core = createMakoo();
		core.useAdapter(adapter(() => handle, unmount));
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		const container = host.querySelector('div');
		panel.stop();
		expect(unmount).toHaveBeenCalledWith(handle);
		expect(container?.isConnected).toBe(false);
		expect(panel.status).toBe('idle');
	});

	it('unregisters a stopped component as soon as it is removed and allows reapplying', () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const core = createMakoo();
		core.useAdapter(adapter(() => 'handle'));
		const declaration = inject({
			name: 'panel',
			injectAt: '#host',
			adapter: 'plain',
			component: {}
		});
		core.apply([declaration]);
		const panel = componentOf(core, 'panel');
		panel.stop();
		panel.remove();
		expect(() => core.injection('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		expect(() => panel.stop()).not.toThrow();
		expect(() => panel.remove()).not.toThrow();
		core.apply([declaration]);
		const replacement = componentOf(core, 'panel');
		handles.push(replacement);
		expect(replacement.status).toBe('mounted');
	});

	it('unmounts synchronously before removing the container, then starts a new execution', () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const containers: HTMLElement[] = [];
		const events: string[] = [];
		const core = createMakoo();
		core.useAdapter(
			adapter(
				({ container }) => {
					containers.push(container);
					events.push('mount');
					return containers.length;
				},
				(handle) => {
					events.push(`unmount:${handle}`);
					expect(containers.at(-1)?.isConnected).toBe(true);
				}
			)
		);
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		panel.start();
		expect(containers).toHaveLength(1);
		panel.stop();
		expect(events).toEqual(['mount', 'unmount:1']);
		expect(containers[0]?.isConnected).toBe(false);
		panel.start();
		expect(containers).toHaveLength(2);
		expect(containers[0]).not.toBe(containers[1]);
		expect(containers[1]?.parentElement).toBe(host);
		expect(panel.status).toBe('mounted');
		panel.remove();
		expect(containers[1]?.isConnected).toBe(false);
		expect(() => core.injection('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		expect(() => panel.start()).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
		);
	});

	it.each([
		undefined,
		50
	])('waits for a later target and times out once with budget %s', async (timeout) => {
		const core = createMakoo();
		const mount = vi.fn(() => 'handle');
		core.useAdapter(adapter(mount));
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {}, timeout })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		expect(panel.status).toBe('waiting');
		expect(mount).not.toHaveBeenCalled();
		const budget = timeout ?? 15000;
		vi.advanceTimersByTime(budget - 1);
		document.body.append(document.createElement('div'));
		await Promise.resolve();
		expect(panel.status).toBe('waiting');
		await vi.advanceTimersByTimeAsync(1);
		expect(panel.status).toBe('failed');
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_TARGET_WAIT_TIMEOUT',
			message: expect.stringContaining('panel')
		});
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		await Promise.resolve();
		expect(mount).not.toHaveBeenCalled();
		panel.start();
		expect(mount).toHaveBeenCalledOnce();
		expect(panel.lastError).toBeUndefined();
		expect(host.querySelector('div')).toBeInstanceOf(HTMLElement);
	});

	it('does not mount after stop while the target is still pending', async () => {
		const core = createMakoo();
		const mount = vi.fn(() => 'handle');
		core.useAdapter(adapter(mount));
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		panel.stop();
		await Promise.resolve();
		expect(mount).not.toHaveBeenCalled();
		expect(panel.status).toBe('idle');
		expect(vi.getTimerCount()).toBe(0);
	});

	it('does not mount when a waiting subscriber stops the injection before the target arrives', async () => {
		const mount = vi.fn(() => 'handle');
		const unmount = vi.fn();
		const core = createMakoo();
		core.useAdapter(adapter(mount, unmount));
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		panel.stop();
		mount.mockClear();
		unmount.mockClear();
		const unsubscribe = panel.subscribe(() => {
			if (panel.status === 'waiting') panel.stop();
		});
		panel.start();
		unsubscribe();
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		await Promise.resolve();
		expect(panel.status).toBe('idle');
		expect(mount).not.toHaveBeenCalled();
		expect(unmount).not.toHaveBeenCalled();
		expect(host.children).toHaveLength(0);
	});

	it('skips a residue-locked element on restart and reports lockedSkipped on timeout', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const mount = vi.fn(() => 'handle');
		const unmount = vi.fn(() => {
			throw new Error('unmount failed');
		});
		const core = createMakoo();
		core.useAdapter(adapter(mount, unmount));
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: 'plain',
				component: {},
				timeout: 50
			})
		]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		expect(panel.status).toBe('mounted');

		panel.stop();
		expect(panel.status).toBe('failed');
		expect(panel.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');

		unmount.mockReset();
		panel.start();
		expect(panel.status).toBe('waiting');
		expect(mount).toHaveBeenCalledOnce();

		await vi.advanceTimersByTimeAsync(50);
		expect(panel.status).toBe('failed');
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_TARGET_WAIT_TIMEOUT',
			details: expect.objectContaining({ lockedSkipped: 1 })
		});

		const fresh = document.createElement('section');
		fresh.id = 'host';
		document.body.append(fresh);
		panel.start();
		expect(panel.status).toBe('mounted');
		expect(mount).toHaveBeenCalledTimes(2);
		expect(fresh.querySelector('div')).toBeInstanceOf(HTMLElement);
	});

	it.each([
		false,
		true
	])('continues a batch after an earlier mount removes a later feature, replacement=%s', (replace) => {
		const host = document.createElement('button');
		host.id = 'host';
		document.body.append(host);
		const removedCallback = vi.fn();
		const replacementCallback = vi.fn();
		const thirdCallback = vi.fn();
		let removed: ListenerInjection | undefined;
		const core = createMakoo();
		core.useAdapter(
			adapter(() => {
				removed = core.listener('second');
				removed.remove();
				if (replace) {
					core.apply([
						listen({
							name: 'second',
							listenAt: '#host',
							type: 'click',
							callback: replacementCallback
						})
					]);
					const replacement = core.listener('second');
					handles.push(replacement);
					replacement.stop();
				}
				return 'handle';
			})
		);
		expect(() =>
			core.apply([
				inject({ name: 'first', injectAt: '#host', adapter: 'plain', component: {} }),
				listen({
					name: 'second',
					listenAt: '#host',
					type: 'click',
					callback: removedCallback
				}),
				listen({ name: 'third', listenAt: '#host', type: 'click', callback: thirdCallback })
			])
		).not.toThrow();
		handles.push(componentOf(core, 'first'), core.listener('third'));
		expect(() => removed?.start()).toThrow(/was removed/);
		expect(core.listener('third').status).toBe('bound');
		if (replace) {
			expect(core.listener('second')).not.toBe(removed);
			expect(core.listener('second').status).toBe('idle');
		} else {
			expect(() => core.listener('second')).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
		}
		host.click();
		expect(removedCallback).not.toHaveBeenCalled();
		expect(replacementCallback).not.toHaveBeenCalled();
		expect(thirdCallback).toHaveBeenCalledOnce();
	});

	it('rejects an unknown adapter before starting anything else in the batch', () => {
		const host = document.createElement('button');
		host.className = 'play';
		document.body.append(host);
		const callback = vi.fn();
		const mount = vi.fn(() => 'handle');
		const core = createMakoo();
		core.useAdapter(adapter(mount));
		expect(() =>
			core.apply([
				listen({ name: 'play', listenAt: '.play', type: 'click', callback }),
				inject({ name: 'panel', injectAt: '#host', adapter: 'missing', component: {} })
			])
		).toThrow(
			expect.objectContaining({
				code: 'MAKOO_ADAPTER_NOT_FOUND',
				message: expect.stringContaining('missing')
			})
		);
		host.click();
		expect(callback).not.toHaveBeenCalled();
		expect(mount).not.toHaveBeenCalled();
		expect(() => core.listener('play')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		expect(() => core.injection('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('rejects a duplicate adapter name and keeps the original', () => {
		const core = createMakoo();
		const first = vi.fn(() => 'first');
		const second = vi.fn(() => 'second');
		core.useAdapter(adapter(first));
		expect(() => core.useAdapter(adapter(second))).toThrow(
			expect.objectContaining({
				code: 'MAKOO_ADAPTER_NAME_CONFLICT',
				message: expect.stringContaining('plain')
			})
		);
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
		handles.push(componentOf(core, 'panel'));
		expect(first).toHaveBeenCalledOnce();
		expect(second).not.toHaveBeenCalled();
	});

	it('shares the feature namespace and leaves a mount failure inside its own feature', () => {
		const button = document.createElement('button');
		button.className = 'play';
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(button, host);
		const callback = vi.fn();
		const core = createMakoo();
		core.useAdapter(
			adapter(() => {
				throw new Error('mount failed');
			})
		);
		core.apply([
			listen({ name: 'play', listenAt: '.play', type: 'click', callback }),
			inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })
		]);
		const panel = componentOf(core, 'panel');
		handles.push(core.listener('play'), panel);
		button.click();
		expect(callback).toHaveBeenCalledOnce();
		expect(panel.status).toBe('failed');
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_MOUNT_FAILED',
			cause: expect.objectContaining({ message: 'mount failed' })
		});
		expect(console.error).toHaveBeenCalledWith(panel.lastError);
		expect(host.querySelector('div')).toBeNull();
		expect(() =>
			core.apply([listen({ name: 'panel', listenAt: '.play', type: 'click', callback() {} })])
		).toThrow(expect.objectContaining({ code: 'MAKOO_INJECTION_NAME_CONFLICT' }));
		expect(panel.status).toBe('failed');
	});

	it('reports a state subscriber failure without hiding the injection failure', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const subscriberError = new Error('subscriber failed');
		const seen: string[] = [];
		const core = createMakoo();
		core.useAdapter(
			adapter(
				() => 'handle',
				() => {
					throw new Error('unmount failed');
				}
			)
		);
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
		const panel = componentOf(core, 'panel');
		handles.push(panel);
		panel.subscribe(() => {
			throw subscriberError;
		});
		panel.subscribe(() => {
			seen.push(panel.status);
		});
		host.replaceWith(host.cloneNode());
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		expect(seen).toContain('failed');
		expect(console.error).toHaveBeenCalledWith(
			expect.objectContaining({
				code: 'MAKOO_STATE_SUBSCRIBER_FAILED',
				cause: subscriberError,
				message: expect.stringContaining('"panel"')
			})
		);
	});
});
