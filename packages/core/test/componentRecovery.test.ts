import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ComponentInjection, createMakoo, inject, type MountAdapter } from '../src';

describe('injection target recovery', () => {
	const controls: ComponentInjection[] = [];
	beforeEach(() => {
		document.body.replaceChildren();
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

	function componentOf(core: ReturnType<typeof createMakoo>, name: string): ComponentInjection {
		const found = core.injection(name);
		if (found.kind !== 'component') throw new Error(`Expected component "${name}"`);
		return found;
	}

	function mountInjection(reinject = false, timeout?: number) {
		const parent = document.createElement('section');
		const host = document.createElement('div');
		host.id = 'host';
		parent.append(host);
		document.body.append(parent);
		const mount = vi.fn(async ({ container }: { container: HTMLElement }) => container);
		const unmount = vi.fn(async () => {});
		const core = createMakoo();
		const plainAdapter: MountAdapter = { mount, unmount };
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {},
				reinject,
				timeout
			})
		]);
		const panel = componentOf(core, 'panel');
		controls.push(panel);
		const container = mount.mock.calls[0]?.[0].container as HTMLElement;
		return { core, panel, host, parent, container, mount, unmount };
	}

	it('cleans the old mount before reinjecting into a replacement target', async () => {
		const { panel, host, container, mount, unmount } = mountInjection(true);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const replacement = host.cloneNode() as HTMLElement;
		unmount.mockImplementation(async () => {
			expect(mount).toHaveBeenCalledOnce();
			expect(container.parentElement).toBe(host);
		});
		host.replaceWith(replacement);
		await vi.waitFor(() => expect(mount).toHaveBeenCalledTimes(2), { interval: 1 });
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(unmount).toHaveBeenCalledExactlyOnceWith(container);
		expect(mount).toHaveBeenCalledTimes(2);
		expect(mount.mock.calls[1]?.[0].container.parentElement).toBe(replacement);
		expect(panel.status).toBe('mounted');
		unmount.mockReset();
	});

	it('can stop reinjection from a waiting state notification before a replacement appears', async () => {
		const { panel, host, mount, unmount } = mountInjection(true);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const unsubscribe = panel.subscribe(() => {
			if (panel.status !== 'waiting') return;
			unsubscribe();
			panel.stop();
		});
		host.remove();
		await vi.waitFor(() => expect(unmount).toHaveBeenCalledOnce(), { interval: 1 });
		document.body.append(host.cloneNode());
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('idle');
		expect(mount).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('keeps the mount through same-delivery moves, selector changes, and content updates', async () => {
		const { panel, host, parent, container, mount, unmount } = mountInjection(true);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const snapshot = panel.status;
		parent.remove();
		document.body.append(parent);
		container.remove();
		host.append(container);
		host.id = 'reused';
		host.className = 'changed';
		host.append(document.createTextNode('another item'));
		await vi.advanceTimersByTimeAsync(0);
		expect(mount).toHaveBeenCalledOnce();
		expect(unmount).not.toHaveBeenCalled();
		expect(panel.status).toBe(snapshot);
	});

	it('waits for a pending mount before unmounting a container removed by the host', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		let resolveMount: (handle: string) => void = () => {};
		let container: HTMLElement | undefined;
		const order: string[] = [];
		const mount = vi.fn(({ container: mountedContainer }: { container: HTMLElement }) => {
			container = mountedContainer;
			return new Promise<string>((resolve) => {
				resolveMount = resolve;
			});
		});
		const unmount = vi.fn(async () => {
			order.push('unmount');
		});
		const core = createMakoo();
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: { mount, unmount },
				component: {}
			})
		]);
		const panel = componentOf(core, 'panel');
		controls.push(panel);
		const statuses: string[] = [];
		panel.subscribe(() => statuses.push(panel.status));
		expect(container).toBeDefined();

		container?.remove();
		await vi.advanceTimersByTimeAsync(0);
		expect(unmount).not.toHaveBeenCalled();
		expect(panel.status).not.toBe('mounted');

		resolveMount('handle');
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(order).toEqual(['unmount']);
		expect(unmount).toHaveBeenCalledOnce();
		expect(container?.isConnected).toBe(false);
		expect(panel.lastError?.code).toBe('MAKOO_TARGET_DETACHED');
		expect(statuses).not.toContain('mounted');
	});

	it('fails when the adapter removes its container synchronously during mount', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const order: string[] = [];
		const mount = vi.fn(async ({ container }: { container: HTMLElement }) => {
			container.remove();
			order.push('remove-container');
			return 'handle';
		});
		const unmount = vi.fn(async () => {
			order.push('unmount');
		});
		const core = createMakoo();
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: { mount, unmount }, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		controls.push(panel);
		const statuses: string[] = [];
		panel.subscribe(() => statuses.push(panel.status));

		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });

		expect(order).toEqual(['remove-container', 'unmount']);
		expect(panel.lastError?.code).toBe('MAKOO_TARGET_DETACHED');
		expect(statuses).not.toContain('mounted');
	});

	it('keeps a mount rejection failed after leave without reinjecting a returned target', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		let rejectMount: (cause: Error) => void = () => {};
		const mount = vi.fn(
			() =>
				new Promise((_, reject) => {
					rejectMount = reject;
				})
		);
		const core = createMakoo();
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: { mount, unmount: async () => {} },
				component: {},
				reinject: true
			})
		]);
		const panel = componentOf(core, 'panel');
		controls.push(panel);
		host.remove();
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('waiting');

		document.body.append(host.cloneNode());
		await vi.advanceTimersByTimeAsync(0);
		expect(mount).toHaveBeenCalledOnce();

		const cause = new Error('mount rejected after leave');
		rejectMount(cause);
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError).toMatchObject({ code: 'MAKOO_MOUNT_FAILED', cause });
		expect(mount).toHaveBeenCalledOnce();
	});

	it.each([
		undefined,
		50
	])('gives recovery a fresh budget %s and does not retry timeout', async (timeout) => {
		const { panel, host, mount } = mountInjection(true, timeout);
		const budget = timeout ?? 15000;
		await vi.advanceTimersByTimeAsync(budget * 2);
		host.remove();
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('waiting');
		await vi.advanceTimersByTimeAsync(budget - 1);
		document.body.append(document.createElement('div'));
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('waiting');
		await vi.advanceTimersByTimeAsync(1);
		expect(panel.lastError?.code).toBe('MAKOO_TARGET_WAIT_TIMEOUT');
		document.body.append(host);
		await vi.advanceTimersByTimeAsync(0);
		expect(mount).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
		panel.start();
		expect(mount).toHaveBeenCalledTimes(2);
	});

	it('reports TARGET_DETACHED when unmount outlasts timeout without reinject', async () => {
		const { panel, host, unmount } = mountInjection(false, 50);
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('mounted');

		let finishUnmount!: () => void;
		unmount.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					finishUnmount = resolve;
				})
		);

		host.remove();
		await vi.advanceTimersByTimeAsync(100);
		expect(panel.status).toBe('waiting');
		expect(panel.lastError).toBeUndefined();

		finishUnmount();
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('failed');
		expect(panel.lastError?.code).toBe('MAKOO_TARGET_DETACHED');
	});

	it('starts the recovery wait budget only after slow unmount settles', async () => {
		const { panel, host, unmount } = mountInjection(true, 50);
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('mounted');

		let finishUnmount!: () => void;
		unmount.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					finishUnmount = resolve;
				})
		);

		host.remove();
		await vi.advanceTimersByTimeAsync(100);
		expect(panel.status).toBe('waiting');
		expect(panel.lastError).toBeUndefined();

		finishUnmount();
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('waiting');

		await vi.advanceTimersByTimeAsync(49);
		expect(panel.status).toBe('waiting');
		await vi.advanceTimersByTimeAsync(1);
		expect(panel.status).toBe('failed');
		expect(panel.lastError?.code).toBe('MAKOO_TARGET_WAIT_TIMEOUT');
	});

	it.each([
		'stop',
		'remove'
	] as const)('lets %s override recovery during its waiting notification', async (operation) => {
		const { panel, host, mount } = mountInjection(true);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		panel.subscribe(() => {
			if (panel.status === 'waiting') panel[operation]();
		});
		host.remove();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), {
			interval: 1
		});
		document.body.append(host.cloneNode());
		await vi.advanceTimersByTimeAsync(0);
		expect(mount).toHaveBeenCalledOnce();
		expect(panel.status).toBe('idle');
		expect(vi.getTimerCount()).toBe(0);
	});

	it('escalates on leave + cleanup failure without reinjecting, and locks only the failed element', async () => {
		const { panel, host, container, mount, unmount } = mountInjection(true);
		unmount.mockImplementation(async () => {
			throw new Error('unmount failed');
		});
		const replacement = host.cloneNode() as HTMLElement;
		host.replaceWith(replacement);
		await vi.waitFor(() => expect(panel.status).toBe('failed'), {
			interval: 1
		});
		expect(container.isConnected).toBe(false);
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: expect.arrayContaining([
				expect.objectContaining({
					code: 'MAKOO_UNMOUNT_FAILED',
					cause: expect.objectContaining({ message: 'unmount failed' })
				})
			])
		});
		expect(mount).toHaveBeenCalledOnce();

		// Cleanup failure locks only the old element: stop() resets to idle and start() mounts on the replacement.
		panel.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(panel.status).toBe('idle');
		unmount.mockReset();
		panel.start();
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(mount).toHaveBeenCalledTimes(2);
		expect(mount.mock.calls[1]?.[0].container.parentElement).toBe(replacement);
	});

	it('rejects a container moved outside its target during mount before publishing mounted', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const unmount = vi.fn(async () => {});
		const core = createMakoo();
		const plainAdapter: MountAdapter = {
			async mount({ container }) {
				document.body.append(container);
				return container;
			},
			unmount
		};
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		controls.push(panel);
		const statuses: string[] = [];
		panel.subscribe(() => statuses.push(panel.status));
		await vi.advanceTimersByTimeAsync(0);
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(unmount).toHaveBeenCalledOnce();
		expect(statuses).not.toContain('mounted');
		expect(panel.status).toBe('failed');
		expect(panel.lastError?.code).toBe('MAKOO_TARGET_DETACHED');
	});

	it('starts validity observation on the shared observer and cleans it up on stop', async () => {
		const observe = vi.spyOn(MutationObserver.prototype, 'observe');
		const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
		const { panel, host, mount, unmount } = mountInjection(true);
		expect(observe).toHaveBeenCalledOnce();
		panel.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(disconnect).toHaveBeenCalledOnce();
		host.replaceWith(host.cloneNode());
		await vi.advanceTimersByTimeAsync(0);
		expect(mount).toHaveBeenCalledOnce();
		expect(unmount).toHaveBeenCalledOnce();
	});

	it.each([
		'target',
		'ancestor',
		'container',
		'outside'
	] as const)('cleans up a disconnected %s without reinjection', async (removedPart) => {
		const { panel, host, parent, container, mount, unmount } = mountInjection();
		if (removedPart === 'target') host.remove();
		if (removedPart === 'ancestor') parent.remove();
		if (removedPart === 'container') container.remove();
		if (removedPart === 'outside') document.body.append(container);
		await vi.waitFor(() => expect(panel.status).toBe('failed'), {
			interval: 1
		});
		expect(unmount).toHaveBeenCalledExactlyOnceWith(container);
		expect(container.isConnected).toBe(false);
		expect(panel.status).toBe('failed');
		expect(panel.lastError?.code).toBe('MAKOO_TARGET_DETACHED');
		expect(mount).toHaveBeenCalledOnce();
	});
});
