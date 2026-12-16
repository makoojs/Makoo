import {
	type ComponentInjection,
	type ComponentStatus,
	coreErrors,
	createMakoo,
	inject,
	injectEach,
	type ListenerInjection,
	type ListenerStatus,
	type ListenerView,
	listen,
	type MakooError,
	type MountedInjection,
	type ObservationNotice
} from '@makoojs/core';
import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	type SvelteListener,
	type SvelteMountRoot,
	svelteAdapter,
	useAttachedListener,
	useInjection,
	useListener
} from '../src';
import SvelteHookCaller from './components/SvelteHookCaller.svelte';
import SvelteNameSwitch from './components/SvelteNameSwitch.svelte';
import SveltePanel from './components/SveltePanel.svelte';
import SvelteSiblingListeners from './components/SvelteSiblingListeners.svelte';

type ListenerSnapshot = {
	status: ListenerStatus;
	lastError: MakooError | undefined;
};

function stateSource<T>(initial: Readonly<T>) {
	let snapshot = initial;
	const subscribers = new Set<() => void>();
	const view = {
		getSnapshot: () => snapshot,
		subscribe(notify: () => void) {
			subscribers.add(notify);
			return () => {
				subscribers.delete(notify);
			};
		}
	};
	return {
		view,
		get subscriptions() {
			return subscribers.size;
		},
		publish(next: Readonly<T>) {
			snapshot = next;
			for (const notify of subscribers) notify();
		}
	};
}

function addButton(id: string): void {
	const button = document.createElement('button');
	button.id = id;
	document.body.append(button);
}

function toListenerView(source: ReturnType<typeof stateSource<ListenerSnapshot>>): ListenerView {
	return {
		get status() {
			return source.view.getSnapshot().status;
		},
		get lastError() {
			return source.view.getSnapshot().lastError;
		},
		subscribe: source.view.subscribe
	};
}

describe('Svelte hook subscriptions at the adapter boundary', () => {
	const roots: SvelteMountRoot[] = [];
	let componentState: ReturnType<typeof stateSource<ComponentStatus>>;
	let playState: ReturnType<typeof stateSource<ListenerSnapshot>>;
	let muteState: ReturnType<typeof stateSource<ListenerSnapshot>>;
	let lateState: ReturnType<typeof stateSource<ListenerSnapshot>>;
	let earlyState: ReturnType<typeof stateSource<ListenerSnapshot>>;
	let lateListener: ListenerInjection;
	let switchLateListener: ListenerInjection;
	let earlyListener: ListenerInjection;
	let injection: ComponentInjection;
	let container: HTMLDivElement;

	async function mountPanel(props: Record<string, unknown> = {}): Promise<SvelteMountRoot> {
		const root = await svelteAdapter.mount({
			component: SveltePanel,
			props,
			container,
			injection,
			listener: () => lateListener
		});
		roots.push(root);
		return root;
	}

	function lookupSwitchListener(name: string): ListenerInjection {
		if (name === 'late') return switchLateListener;
		if (name === 'early') return earlyListener;
		throw coreErrors.createThrowable('MAKOO_INJECTION_NOT_FOUND', { details: { name } });
	}

	async function mountNameSwitch(
		props: Record<string, unknown> = {},
		listenerLookup: (name: string) => ListenerInjection = lookupSwitchListener
	): Promise<SvelteMountRoot> {
		const root = await svelteAdapter.mount({
			component: SvelteNameSwitch,
			props,
			container,
			injection,
			listener: listenerLookup
		});
		roots.push(root);
		return root;
	}

	beforeEach(() => {
		container = document.createElement('div');
		document.body.append(container);
		componentState = stateSource<ComponentStatus>('mounted');
		playState = stateSource<ListenerSnapshot>({ status: 'waiting', lastError: undefined });
		muteState = stateSource<ListenerSnapshot>({ status: 'waiting', lastError: undefined });
		lateState = stateSource<ListenerSnapshot>({ status: 'waiting', lastError: undefined });
		earlyState = stateSource<ListenerSnapshot>({ status: 'waiting', lastError: undefined });
		injection = {
			kind: 'component',
			name: 'panel',
			get status() {
				return componentState.view.getSnapshot();
			},
			lastError: undefined,
			attachedListeners: {
				play: toListenerView(playState),
				mute: toListenerView(muteState)
			},
			start() {},
			stop() {},
			remove() {},
			subscribe: componentState.view.subscribe
		};
		lateListener = {
			kind: 'listener',
			name: 'late',
			get status() {
				return lateState.view.getSnapshot().status;
			},
			get lastError() {
				return lateState.view.getSnapshot().lastError;
			},
			start() {},
			stop() {},
			remove() {},
			subscribe: lateState.view.subscribe
		};
		switchLateListener = {
			kind: 'listener',
			name: 'late',
			get status() {
				return lateState.view.getSnapshot().status;
			},
			get lastError() {
				return lateState.view.getSnapshot().lastError;
			},
			start() {},
			stop: vi.fn(),
			remove() {},
			subscribe: lateState.view.subscribe
		};
		earlyListener = {
			kind: 'listener',
			name: 'early',
			get status() {
				return earlyState.view.getSnapshot().status;
			},
			get lastError() {
				return earlyState.view.getSnapshot().lastError;
			},
			start() {},
			stop: vi.fn(),
			remove() {},
			subscribe: earlyState.view.subscribe
		};
	});

	afterEach(async () => {
		for (const root of roots.splice(0)) await svelteAdapter.unmount(root);
		await Promise.resolve();
		container.remove();
	});

	it('does not subscribe to injection or listener state through useInjection', async () => {
		await mountPanel({ title: 'panel' });
		expect(componentState.subscriptions).toBe(0);
		expect(playState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(0);
		expect(lateState.subscriptions).toBe(0);

		componentState.publish('waiting');
		playState.publish({ status: 'bound', lastError: undefined });
		await tick();
		expect(container.querySelector('#title')?.textContent).toBe('panel');
	});

	it('renders sibling consumers with independent attached listener statuses', async () => {
		const root = await svelteAdapter.mount({
			component: SvelteSiblingListeners,
			props: undefined,
			container,
			injection,
			listener: () => lateListener
		});
		roots.push(root);

		expect(container.querySelector('#play-status')?.textContent).toBe('waiting');
		expect(container.querySelector('#mute-status')?.textContent).toBe('waiting');
		muteState.publish({ status: 'bound', lastError: undefined });
		await tick();
		expect(container.querySelector('#play-status')?.textContent).toBe('waiting');
		expect(container.querySelector('#mute-status')?.textContent).toBe('bound');

		playState.publish({ status: 'bound', lastError: undefined });
		await tick();
		expect(container.querySelector('#play-status')?.textContent).toBe('bound');
		expect(container.querySelector('#mute-status')?.textContent).toBe('bound');
	});

	it('releases every hook subscription after unmount settles', async () => {
		const root = await mountPanel({
			attachedName: 'play',
			secondAttachedName: 'mute',
			standaloneName: 'late'
		});
		expect(playState.subscriptions).toBe(1);
		expect(muteState.subscriptions).toBe(1);
		expect(lateState.subscriptions).toBe(1);

		await svelteAdapter.unmount(root);
		roots.splice(roots.indexOf(root), 1);
		expect(container.innerHTML).toBe('');
		await Promise.resolve();
		expect(playState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(0);
		expect(lateState.subscriptions).toBe(0);
	});

	it('follows attached and standalone listener name changes', async () => {
		await mountNameSwitch();
		expect(container.querySelector('#attached')?.textContent).toBe('play:waiting');
		expect(container.querySelector('#standalone')?.textContent).toBe('late:waiting');

		container.querySelector<HTMLButtonElement>('#switch')?.click();
		await tick();
		expect(container.querySelector('#attached')?.textContent).toBe('mute:waiting');
		expect(container.querySelector('#standalone')?.textContent).toBe('early:waiting');

		playState.publish({ status: 'bound', lastError: undefined });
		lateState.publish({ status: 'bound', lastError: undefined });
		await tick();
		expect(container.querySelector('#attached')?.textContent).toBe('mute:waiting');
		expect(container.querySelector('#standalone')?.textContent).toBe('early:waiting');

		muteState.publish({ status: 'bound', lastError: undefined });
		earlyState.publish({ status: 'bound', lastError: undefined });
		await tick();
		expect(container.querySelector('#attached')?.textContent).toBe('mute:bound');
		expect(container.querySelector('#standalone')?.textContent).toBe('early:bound');

		await Promise.resolve();
		expect(playState.subscriptions).toBe(0);
		expect(lateState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(1);
		expect(earlyState.subscriptions).toBe(1);
	});

	it('uses the current standalone listener for commands', async () => {
		await mountNameSwitch();

		container.querySelector<HTMLButtonElement>('#stop')?.click();
		expect(switchLateListener.stop).toHaveBeenCalledTimes(1);
		expect(earlyListener.stop).not.toHaveBeenCalled();

		container.querySelector<HTMLButtonElement>('#switch')?.click();
		await tick();
		container.querySelector<HTMLButtonElement>('#stop')?.click();
		expect(switchLateListener.stop).toHaveBeenCalledTimes(1);
		expect(earlyListener.stop).toHaveBeenCalledTimes(1);
	});

	it('rejects during initialization for a missing getter-based attached listener', async () => {
		await expect(mountNameSwitch({ initialAttachedName: 'missing' })).rejects.toMatchObject(
			expect.objectContaining({
				code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
				details: { name: 'panel', listener: 'missing' }
			})
		);
	});

	it('rejects during initialization for a missing getter-based standalone listener', async () => {
		await expect(mountNameSwitch({ initialStandaloneName: 'missing' })).rejects.toMatchObject(
			expect.objectContaining({
				code: 'MAKOO_INJECTION_NOT_FOUND',
				details: { name: 'missing' }
			})
		);
	});

	it.each([
		{
			props: { switchAttachedTo: 'missing' },
			error: {
				code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
				details: { name: 'panel', listener: 'missing' }
			}
		},
		{
			props: { switchAttachedTo: 'play', switchStandaloneTo: 'missing' },
			error: { code: 'MAKOO_INJECTION_NOT_FOUND', details: { name: 'missing' } }
		}
	] as const)('throws the not-found error when a getter-based name changes to a missing listener', async ({
		props,
		error
	}) => {
		await mountNameSwitch(props);
		const button = container.querySelector<HTMLButtonElement>('#switch');
		if (!button) throw new Error('Expected the switch button');

		button.click();
		expect(() => flushSync()).toThrow(expect.objectContaining(error));
	});

	it('keeps the resolved standalone listener while a getter-based name stays unchanged', async () => {
		let gone = false;
		const lookup = (name: string): ListenerInjection => {
			if (!gone && name === 'late') return switchLateListener;
			throw coreErrors.createThrowable('MAKOO_INJECTION_NOT_FOUND', { details: { name } });
		};
		await mountNameSwitch({}, lookup);
		gone = true;

		lateState.publish({ status: 'bound', lastError: undefined });
		await tick();
		expect(container.querySelector('#standalone')?.textContent).toBe('late:bound');

		container.querySelector<HTMLButtonElement>('#stop')?.click();
		expect(switchLateListener.stop).toHaveBeenCalledTimes(1);

		lateState.publish({ status: 'waiting', lastError: undefined });
		await tick();
		expect(container.querySelector('#standalone')?.textContent).toBe('late:waiting');
	});
});

describe('Svelte hook API', () => {
	const controls: Array<{ remove(): void }> = [];

	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
	});

	afterEach(async () => {
		for (const control of controls.splice(0))
			try {
				control.remove();
			} catch {}
		await Promise.resolve();
		document.body.replaceChildren();
		vi.restoreAllMocks();
	});

	it('returns kind, name, stop, and remove for a top-level component and removes it from inside Svelte', async () => {
		const core = createMakoo();
		let received: MountedInjection | undefined;
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SveltePanel,
				props: {
					removeComponent: true,
					reportInjection: (view: MountedInjection) => (received = view)
				}
			})
		]);
		const injection = core.injection('panel');
		if (injection.kind !== 'component') throw new Error('Expected a component injection');
		controls.push(injection);

		expect(received).toMatchObject({ kind: 'component', name: 'panel' });
		expect(Object.keys(received ?? {}).sort()).toEqual(['kind', 'name', 'remove', 'stop']);
		document.querySelector<HTMLButtonElement>('#host button:last-child')?.click();
		expect(() => injection.start()).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
		);
		await vi.waitFor(
			() => expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0),
			{ interval: 1 }
		);
	});

	it('returns only the Child stop command and stops that Child from inside Svelte', async () => {
		const core = createMakoo();
		let received: MountedInjection | undefined;
		core.apply([
			injectEach({
				name: 'badges',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SveltePanel,
				props: { reportInjection: (view: MountedInjection) => (received = view) }
			})
		]);
		const each = core.injection('badges');
		if (each.kind !== 'component-each') throw new Error('Expected a component-each');
		controls.push(each);

		expect(received).toMatchObject({ kind: 'component-child', name: 'badges#0' });
		expect(Object.keys(received ?? {}).sort()).toEqual(['kind', 'name', 'stop']);
		document.querySelector<HTMLButtonElement>('#host button')?.click();
		await vi.waitFor(() => expect(each.children).toHaveLength(0), { interval: 1 });
	});

	it('rejects a missing attached listener in a component with Core details', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const core = createMakoo();
		core.apply([
			inject({
				name: 'missing-panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SveltePanel,
				props: { attachedName: 'missing' }
			})
		]);
		const missing = core.injection('missing-panel');
		controls.push(missing);

		await vi.waitFor(() => expect(missing.status).toBe('failed'), { interval: 1 });
		expect(missing.lastError?.cause).toMatchObject({
			code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
			details: { name: 'missing-panel', listener: 'missing' }
		});
	});

	it('rejects attached listener lookup from an Each Child with a diagnostic', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const core = createMakoo();
		const notices: ObservationNotice[] = [];
		core.observe((notice) => notices.push(notice));
		core.apply([
			injectEach({
				name: 'badges',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SveltePanel,
				props: { attachedName: 'play' }
			})
		]);
		const each = core.injection('badges');
		if (each.kind !== 'component-each') throw new Error('Expected a component-each');
		controls.push(each);

		await vi.waitFor(
			() =>
				expect(notices).toEqual(
					expect.arrayContaining([
						expect.objectContaining({
							type: 'diagnostic',
							name: 'badges',
							child: 'badges#0',
							error: expect.objectContaining({
								cause: expect.objectContaining({
									code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
									details: { name: 'badges#0', listener: 'play' }
								})
							})
						})
					])
				),
			{ interval: 1 }
		);
	});

	it('rejects a standalone listener name through the attached listener hook', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const core = createMakoo();
		core.apply([
			listen({
				name: 'external',
				listenAt: '#external',
				type: 'click',
				callback: () => {}
			}),
			inject({
				name: 'external-panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SveltePanel,
				props: { attachedName: 'external' }
			})
		]);
		const externalPanel = core.injection('external-panel');
		controls.push(core.listener('external'), externalPanel);

		await vi.waitFor(() => expect(externalPanel.status).toBe('failed'), { interval: 1 });
		expect(externalPanel.lastError?.cause).toMatchObject({
			code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
			details: { name: 'external-panel', listener: 'external' }
		});
	});

	it('exposes standalone listener commands and status through timeout and recovery', async () => {
		const core = createMakoo();
		let received: SvelteListener | undefined;
		core.apply([
			listen({
				name: 'late',
				listenAt: '#late',
				type: 'click',
				callback: () => {},
				timeout: 20
			}),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SveltePanel,
				props: {
					standaloneName: 'late',
					reportListener: (view: SvelteListener) => (received = view)
				}
			})
		]);
		const listener = core.listener('late');
		controls.push(listener, core.injection('panel'));

		expect(Object.keys(received ?? {}).sort()).toEqual([
			'kind',
			'lastError',
			'name',
			'remove',
			'start',
			'status',
			'stop'
		]);
		expect(received).toMatchObject({ kind: 'listener', name: 'late' });
		expect(received?.status).toBe('waiting');

		await vi.waitFor(() => expect(listener.status).toBe('failed'));
		expect(listener.lastError).toMatchObject({ code: 'MAKOO_TARGET_WAIT_TIMEOUT' });
		await vi.waitFor(() =>
			expect(document.querySelector('#host #standalone')?.textContent).toBe(
				'failed:MAKOO_TARGET_WAIT_TIMEOUT'
			)
		);

		const target = document.createElement('button');
		target.id = 'late';
		document.body.append(target);
		received?.start();
		await vi.waitFor(() => expect(listener.status).toBe('bound'));
		expect(listener.lastError).toBeUndefined();
		await vi.waitFor(() =>
			expect(document.querySelector('#host #standalone')?.textContent).toBe('bound:none')
		);
	});

	it('renders current listener statuses after a component restarts', async () => {
		const core = createMakoo();
		core.apply([
			listen({
				name: 'late',
				listenAt: '#late',
				type: 'click',
				callback: () => {},
				timeout: 10_000
			}),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SveltePanel,
				props: { attachedName: 'play', standaloneName: 'late' },
				listeners: [
					listen({ name: 'play', listenAt: '#play', type: 'click', callback: () => {} })
				]
			})
		]);
		const component = core.injection('panel');
		const standalone = core.listener('late');
		if (component.kind !== 'component') throw new Error('Expected a component injection');
		controls.push(standalone, component);
		await vi.waitFor(() => {
			expect(component.attachedListeners.play?.status).toBe('waiting');
			expect(document.querySelector('#host #standalone')?.textContent).toBe('waiting:none');
		});
		expect(document.querySelector('#host #attached')?.textContent).toBe('waiting');

		component.stop();
		await vi.waitFor(
			() => expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0),
			{ interval: 1 }
		);
		addButton('play');
		addButton('late');
		await vi.waitFor(() => expect(standalone.status).toBe('bound'));
		component.start();
		await vi.waitFor(() => expect(component.attachedListeners.play?.status).toBe('bound'));
		await vi.waitFor(() => {
			expect(document.querySelector('#host #attached')?.textContent).toBe('bound');
			expect(document.querySelector('#host #standalone')?.textContent).toBe('bound:none');
		});
	});

	it.each([
		'panel',
		'play',
		'missing'
	])('does not resolve %s through the standalone listener hook', async (name) => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const core = createMakoo();
		core.apply([
			listen({ name: 'save', listenAt: '#save', type: 'click', callback: vi.fn() }),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SveltePanel,
				props: { standaloneName: name },
				listeners: [
					listen({ name: 'play', listenAt: '#play', type: 'click', callback: vi.fn() })
				]
			})
		]);
		const injection = core.injection('panel');
		controls.push(core.listener('save'), injection);

		await vi.waitFor(() => expect(injection.status).toBe('failed'), { interval: 1 });
		expect(injection.lastError?.cause).toMatchObject({
			code: 'MAKOO_INJECTION_NOT_FOUND',
			details: { name }
		});
	});

	it.each([
		['useInjection', () => useInjection()],
		['useAttachedListener', () => useAttachedListener('play')],
		['useListener', () => useListener('late')]
	] as const)('rejects %s outside a component mounted by the Svelte adapter', async (_name, useHook) => {
		const target = document.querySelector<HTMLElement>('#host');
		if (!target) throw new Error('Expected the host container');
		let component: ReturnType<typeof mount> | undefined;

		try {
			expect(() => {
				component = mount(SvelteHookCaller, { target, props: { useHook } });
			}).toThrow(expect.objectContaining({ code: 'MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT' }));
		} finally {
			if (component) await unmount(component);
		}
	});

	it.each([
		['useInjection', () => useInjection()],
		['useAttachedListener', () => useAttachedListener('play')],
		['useListener', () => useListener('late')]
	] as const)('propagates Svelte getContext errors when %s is called outside component initialization', (_name, useHook) => {
		expect(useHook).toThrow(
			expect.objectContaining({
				message: expect.stringContaining('lifecycle_outside_component')
			})
		);
	});
});
