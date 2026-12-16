import {
	type ComponentInjection,
	type ComponentStatus,
	createMakoo,
	inject,
	injectEach,
	type ListenerInjection,
	type ListenerStatus,
	type ListenerView,
	listen,
	type MakooRuntime,
	type MountedInjection,
	type ObservationNotice
} from '@makoojs/core';
import {
	type ComponentType,
	createElement,
	StrictMode,
	Suspense,
	useEffect,
	useLayoutEffect,
	useState
} from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	type ReactMountRoot,
	reactAdapter,
	useAttachedListener,
	useInjection,
	useListener
} from '../src';
import { disposeAndWait } from './utils/disposeAndWait';

type InjectionView = {
	kind: string;
	name: string;
	stop: () => void;
	remove: () => void;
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

function listenForUncaughtErrors() {
	const errors: unknown[] = [];
	const listener = (event: Event) => {
		const errorEvent = event as ErrorEvent;
		errors.push(errorEvent.error);
		errorEvent.preventDefault();
	};
	// jsdom lacks reportError; dispatch the error event a browser would.
	vi.stubGlobal('reportError', (error: unknown) => {
		window.dispatchEvent(new ErrorEvent('error', { cancelable: true, error }));
	});
	window.addEventListener('error', listener);
	return {
		errors,
		stop() {
			window.removeEventListener('error', listener);
			vi.unstubAllGlobals();
		}
	};
}

describe('React hook subscriptions at the adapter boundary', () => {
	const adapter = reactAdapter;
	const roots: ReactMountRoot[] = [];
	let componentState: ReturnType<typeof stateSource<ComponentStatus>>;
	let playState: ReturnType<typeof stateSource<ListenerStatus>>;
	let muteState: ReturnType<typeof stateSource<ListenerStatus>>;
	let command: {
		name: string;
		start: ReturnType<typeof vi.fn<() => void>>;
		stop: ReturnType<typeof vi.fn<() => void>>;
		remove: ReturnType<typeof vi.fn<() => void>>;
	};
	let injection: ComponentInjection;
	let container: HTMLDivElement;

	function toListenerView(source: ReturnType<typeof stateSource<ListenerStatus>>): ListenerView {
		return {
			get status() {
				return source.view.getSnapshot();
			},
			lastError: undefined,
			subscribe: source.view.subscribe
		};
	}

	async function mount(component: ComponentType) {
		let committed = false;
		function CommitSignal() {
			useEffect(() => {
				committed = true;
			}, []);
			return createElement(component);
		}
		const root = await adapter.mount({
			component: () => createElement(StrictMode, null, createElement(CommitSignal)),
			props: undefined,
			container,
			injection,
			listener: () => ({}) as ListenerInjection
		});
		roots.push(root);
		await vi.waitFor(() => expect(committed).toBe(true));
	}
	beforeEach(() => {
		container = document.createElement('div');
		document.body.append(container);
		componentState = stateSource<ComponentStatus>('mounted');
		playState = stateSource<ListenerStatus>('waiting');
		muteState = stateSource<ListenerStatus>('waiting');
		command = {
			name: 'panel',
			start: vi.fn(),
			stop: vi.fn(),
			remove: vi.fn()
		};
		const playView = toListenerView(playState);
		const muteView = toListenerView(muteState);
		injection = {
			kind: 'component',
			name: 'panel',
			get status() {
				return componentState.view.getSnapshot();
			},
			lastError: undefined,
			attachedListeners: { play: playView, mute: muteView },
			start: command.start,
			stop: command.stop,
			remove: command.remove,
			subscribe: componentState.view.subscribe
		};
	});
	afterEach(async () => {
		for (const root of roots.splice(0)) await adapter.unmount(root);
		expect(componentState.subscriptions).toBe(0);
		expect(playState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(0);
		container.remove();
	});

	it('keeps the injection object stable across local renders without subscribing to any state', async () => {
		const received: MountedInjection[] = [];
		const renderCounts: number[] = [];
		function Panel() {
			const actions = useInjection();
			const [count, setCount] = useState(0);
			received.push(actions);
			renderCounts.push(count);
			return createElement(
				'button',
				{ type: 'button', onClick: () => setCount(count + 1) },
				count
			);
		}
		await mount(Panel);
		const initialRenders = received.length;
		componentState.publish('waiting');
		playState.publish('bound');
		container.querySelector('button')?.click();
		await vi.waitFor(() => expect(container.textContent).toBe('1'));
		expect(componentState.subscriptions).toBe(0);
		expect(playState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(0);
		expect(renderCounts.slice(initialRenders)).toContain(1);
		expect(renderCounts.slice(initialRenders)).not.toContain(0);
		expect(received.at(-1)).toBe(received[0]);
	});

	it('isolates attached listener subscriptions in sibling consumers', async () => {
		const renders = { play: 0, mute: 0 };
		function Play() {
			const listenerStatus = useAttachedListener('play');
			renders.play += 1;
			return createElement('p', { id: 'play-status' }, listenerStatus.status);
		}
		function Mute() {
			const listenerStatus = useAttachedListener('mute');
			renders.mute += 1;
			return createElement('p', { id: 'mute-status' }, listenerStatus.status);
		}
		await mount(() => createElement('div', null, createElement(Play), createElement(Mute)));
		const initialRenders = { ...renders };
		muteState.publish('bound');
		await vi.waitFor(() =>
			expect(container.querySelector('#mute-status')?.textContent).toBe('bound')
		);
		expect(renders.play).toBe(initialRenders.play);
		expect(renders.mute).toBeGreaterThan(initialRenders.mute);
		const muteRenders = renders.mute;
		playState.publish('bound');
		await vi.waitFor(() =>
			expect(container.querySelector('#play-status')?.textContent).toBe('bound')
		);
		expect(renders.play).toBeGreaterThan(initialRenders.play);
		expect(renders.mute).toBe(muteRenders);
	});

	it('releases the previous listener when the name changes', async () => {
		function Panel() {
			const [name, setName] = useState('play');
			const listenerStatus = useAttachedListener(name);
			return createElement(
				'button',
				{ type: 'button', onClick: () => setName('mute') },
				`${name}:${listenerStatus.status}`
			);
		}
		await mount(Panel);
		expect(playState.subscriptions).toBe(1);
		expect(muteState.subscriptions).toBe(0);
		muteState.publish('bound');
		container.querySelector('button')?.click();
		await vi.waitFor(() => expect(container.textContent).toBe('mute:bound'));
		expect(playState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(1);
		muteState.publish('waiting');
		await vi.waitFor(() => expect(container.textContent).toBe('mute:waiting'));
	});

	it('catches a state change between rendering and subscription', async () => {
		function Panel() {
			const listenerStatus = useAttachedListener('play');
			useLayoutEffect(() => {
				playState.publish('bound');
			}, []);
			return createElement('p', null, listenerStatus.status);
		}
		await mount(Panel);
		await vi.waitFor(() => expect(container.textContent).toBe('bound'));
		expect(playState.subscriptions).toBe(1);
	});

	it('does not subscribe a suspended render and uses the latest snapshot when it commits', async () => {
		let resume!: () => void;
		let pending = true;
		const ready = new Promise<void>((resolve) => {
			resume = resolve;
		});
		function Panel() {
			const listenerStatus = useAttachedListener('play');
			if (pending) throw ready;
			return createElement('p', null, listenerStatus.status);
		}
		await mount(() => createElement(Suspense, { fallback: 'loading' }, createElement(Panel)));
		await vi.waitFor(() => expect(container.textContent).toBe('loading'));
		// Suspended renders have not committed their subscriptions yet.
		expect(playState.subscriptions).toBe(0);
		playState.publish('bound');
		pending = false;
		resume();
		await ready;
		await vi.waitFor(() => expect(container.textContent).toBe('bound'));
		await vi.waitFor(() => expect(playState.subscriptions).toBe(1));
	});
});

describe('React hook API', () => {
	const cores: MakooRuntime[] = [];

	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
	});
	afterEach(async () => {
		await Promise.all(cores.splice(0).map(disposeAndWait));
		document.body.replaceChildren();
		vi.restoreAllMocks();
	});

	it('returns top-level component commands and stops the component from inside React', async () => {
		const core = createMakoo();
		cores.push(core);
		let received: InjectionView | undefined;
		function Panel() {
			const view = useInjection() as InjectionView;
			received = view;
			return createElement('button', { type: 'button', onClick: view.stop }, 'stop');
		}
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: reactAdapter,
				component: Panel
			})
		]);
		const injection = core.injection('panel');
		if (injection.kind !== 'component') throw new Error('Expected a component injection');
		await vi.waitFor(() => expect(received).toBeDefined());

		expect(Object.keys(received ?? {}).sort()).toEqual(['kind', 'name', 'remove', 'stop']);
		expect(received?.kind).toBe('component');
		expect(received?.name).toBe('panel');
		expect(received?.stop).toBe(injection.stop);
		expect(received?.remove).toBe(injection.remove);

		document.querySelector<HTMLButtonElement>('#host button')?.click();
		await vi.waitFor(() => expect(injection.status).toBe('idle'));
		expect(injection.status).toBe('idle');
		expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0);
	});

	it('returns only the Child stop command and stops that Child from inside React', async () => {
		const core = createMakoo();
		cores.push(core);
		let received:
			| (Pick<InjectionView, 'kind' | 'name' | 'stop'> & { remove?: never })
			| undefined;
		function Badge() {
			const view = useInjection() as typeof received;
			received = view ?? undefined;
			return createElement('button', { type: 'button', onClick: view?.stop }, 'stop');
		}
		core.apply([
			injectEach({
				name: 'badges',
				injectAt: '#host',
				adapter: reactAdapter,
				component: Badge
			})
		]);
		const each = core.injection('badges');
		if (each.kind !== 'component-each') throw new Error('Expected a component-each');
		await vi.waitFor(() => expect(each.children).toHaveLength(1), { interval: 1 });
		const child = each.children[0];
		if (!child) throw new Error('Expected a Child injection');
		await vi.waitFor(() => expect(received).toBeDefined());

		expect(Object.keys(received ?? {}).sort()).toEqual(['kind', 'name', 'stop']);
		expect(received).toMatchObject({ kind: 'component-child', name: 'badges#0' });
		expect(received?.stop).toBe(child.stop);

		document.querySelector<HTMLButtonElement>('#host button')?.click();
		await vi.waitFor(() => expect(each.children).toHaveLength(0));
		expect(each.children).toHaveLength(0);
	});

	it('rejects missing attached listeners and Child lookups', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const missingCore = createMakoo();
		cores.push(missingCore);
		function MissingListener() {
			useAttachedListener('missing');
			return null;
		}
		missingCore.apply([
			inject({
				name: 'missing-panel',
				injectAt: '#host',
				adapter: reactAdapter,
				component: MissingListener
			})
		]);
		const missing = missingCore.injection('missing-panel');
		await vi.waitFor(() =>
			expect(missing.lastError).toMatchObject({
				code: 'MAKOO_MOUNT_FAILED',
				cause: expect.objectContaining({
					code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
					details: { name: 'missing-panel', listener: 'missing' }
				})
			})
		);

		const childCore = createMakoo();
		cores.push(childCore);
		const notices: ObservationNotice[] = [];
		childCore.observe((notice) => notices.push(notice));
		function Child() {
			useAttachedListener('play');
			return null;
		}
		childCore.apply([
			injectEach({
				name: 'badges',
				injectAt: '#host',
				adapter: reactAdapter,
				component: Child
			})
		]);
		await vi.waitFor(() =>
			expect(notices).toContainEqual(
				expect.objectContaining({
					type: 'diagnostic',
					name: 'badges',
					child: 'badges#0',
					error: expect.objectContaining({
						code: 'MAKOO_MOUNT_FAILED',
						cause: expect.objectContaining({
							code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
							details: { name: 'badges#0', listener: 'play' }
						})
					})
				})
			)
		);

		const standaloneCore = createMakoo();
		cores.push(standaloneCore);
		standaloneCore.apply([
			listen({
				name: 'external',
				listenAt: '#external',
				type: 'click',
				callback: () => {}
			})
		]);
		function StandaloneListener() {
			useAttachedListener('external');
			return null;
		}
		standaloneCore.apply([
			inject({
				name: 'external-panel',
				injectAt: '#host',
				adapter: reactAdapter,
				component: StandaloneListener
			})
		]);
		const externalPanel = standaloneCore.injection('external-panel');
		await vi.waitFor(() =>
			expect(externalPanel.lastError).toMatchObject({
				code: 'MAKOO_MOUNT_FAILED',
				cause: expect.objectContaining({
					code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
					details: { name: 'external-panel', listener: 'external' }
				})
			})
		);
	});

	it('tracks standalone listener errors through timeout and restart', async () => {
		const core = createMakoo();
		cores.push(core);
		let received:
			| {
					kind: string;
					name: string;
					status: string;
					lastError: { code: string } | undefined;
					start: () => void;
					stop: () => void;
					remove: () => void;
			  }
			| undefined;
		const snapshots: string[] = [];
		function Panel() {
			const view = useListener('late');
			received = view;
			snapshots.push(`${view.status}:${view.lastError?.code ?? 'none'}`);
			return createElement('p', null, `${view.status}:${view.lastError?.code ?? 'none'}`);
		}
		core.apply([
			listen({
				name: 'late',
				listenAt: '#late',
				type: 'click',
				callback: () => {},
				timeout: 200
			}),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: reactAdapter,
				component: Panel
			})
		]);
		const listener = core.listener('late');
		const component = core.injection('panel');
		await vi.waitFor(() => expect(received).toBeDefined());

		expect(Object.keys(received ?? {}).sort()).toEqual([
			'kind',
			'lastError',
			'name',
			'remove',
			'start',
			'status',
			'stop'
		]);
		expect(received?.kind).toBe('listener');
		expect(received?.name).toBe('late');
		expect(received?.status).toBe('waiting');
		expect(received?.start).toBe(listener.start);
		expect(received?.stop).toBe(listener.stop);
		expect(received?.remove).toBe(listener.remove);

		await vi.waitFor(() => expect(listener.status).toBe('failed'));
		expect(listener.lastError).toMatchObject({ code: 'MAKOO_TARGET_WAIT_TIMEOUT' });
		expect(component.status).toBe('mounted');
		expect(document.querySelector('#host p')?.textContent).toBe(
			'failed:MAKOO_TARGET_WAIT_TIMEOUT'
		);
		expect(snapshots).toContain('failed:MAKOO_TARGET_WAIT_TIMEOUT');

		const target = document.createElement('button');
		target.id = 'late';
		document.body.append(target);
		received?.start();
		await vi.waitFor(() => expect(listener.status).toBe('bound'));
		expect(listener.lastError).toBeUndefined();
		expect(document.querySelector('#host p')?.textContent).toBe('bound:none');

		component.stop();
		expect(listener.status).toBe('bound');
	});

	it('stops updating after unmount and reconnects after restart', async () => {
		const core = createMakoo();
		cores.push(core);
		let renderCount = 0;
		let lastAttachedStatus: string | undefined;
		let lastStandaloneStatus: string | undefined;
		function Panel() {
			const attached = useAttachedListener('play');
			const standalone = useListener('late');
			renderCount += 1;
			lastAttachedStatus = attached.status;
			lastStandaloneStatus = standalone.status;
			return createElement('p', null, `${attached.status}/${standalone.status}`);
		}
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
				adapter: reactAdapter,
				component: Panel,
				listeners: [
					listen({
						name: 'play',
						listenAt: '#play',
						type: 'click',
						callback: () => {},
						timeout: 10_000
					})
				]
			})
		]);

		const component = core.injection('panel');
		const standalone = core.listener('late');
		if (component.kind !== 'component') throw new Error('Expected a component injection');
		await vi.waitFor(() => expect(lastAttachedStatus).toBe('waiting'));
		expect(lastAttachedStatus).toBe('waiting');
		expect(lastStandaloneStatus).toBe('waiting');

		component.stop();
		await vi.waitFor(
			() => expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0),
			{ interval: 1 }
		);
		const rendersAfterUnmount = renderCount;
		const attachedStatusAfterUnmount = lastAttachedStatus;
		const standaloneStatusAfterUnmount = lastStandaloneStatus;

		const playTarget = document.createElement('button');
		playTarget.id = 'play';
		document.body.append(playTarget);
		const lateTarget = document.createElement('button');
		lateTarget.id = 'late';
		document.body.append(lateTarget);
		await vi.waitFor(() => expect(standalone.status).toBe('bound'));
		expect(renderCount).toBe(rendersAfterUnmount);
		expect(lastAttachedStatus).toBe(attachedStatusAfterUnmount);
		expect(lastStandaloneStatus).toBe(standaloneStatusAfterUnmount);

		component.start();
		await vi.waitFor(() => {
			expect(lastAttachedStatus).toBe('bound');
			expect(lastStandaloneStatus).toBe('bound');
			expect(component.attachedListeners.play?.status).toBe('bound');
		});
		expect(renderCount).toBeGreaterThan(rendersAfterUnmount);
		expect(document.querySelector('#host p')?.textContent).toBe('bound/bound');
	});

	it('keeps following the removed standalone listener after a same-name replacement', async () => {
		const uncaught = listenForUncaughtErrors();
		const core = createMakoo();
		cores.push(core);
		function Panel() {
			const [, render] = useState(0);
			const save = useListener('save');
			return createElement(
				'div',
				null,
				createElement('p', null, save.status),
				createElement(
					'button',
					{ id: 'refresh', type: 'button', onClick: () => render((count) => count + 1) },
					'refresh'
				),
				createElement('button', { id: 'stop', type: 'button', onClick: save.stop }, 'stop')
			);
		}
		const declaration = listen({
			name: 'save',
			listenAt: '#save',
			type: 'click',
			callback: vi.fn()
		});
		core.apply([
			declaration,
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: reactAdapter,
				component: Panel
			})
		]);
		const target = document.createElement('button');
		target.id = 'save';
		document.body.append(target);
		await vi.waitFor(() =>
			expect(document.querySelector('#host p')?.textContent).toBe('bound')
		);
		core.listener('save').remove();
		core.apply([declaration]);
		document.querySelector<HTMLButtonElement>('#host #refresh')?.click();
		await vi.waitFor(() => expect(document.querySelector('#host p')?.textContent).toBe('idle'));

		document.querySelector<HTMLButtonElement>('#host #stop')?.click();
		expect(core.listener('save').status).toBe('bound');
		expect(uncaught.errors).toEqual([]);
		uncaught.stop();
	});

	it('looks up the standalone listener again when the name changes', async () => {
		const core = createMakoo();
		cores.push(core);
		function Panel() {
			const [name, setName] = useState('save');
			const listener = useListener(name);
			return createElement(
				'div',
				null,
				createElement('p', null, listener.status),
				createElement('button', {
					id: 'switch',
					type: 'button',
					onClick: () => setName('load')
				})
			);
		}
		const saveTarget = document.createElement('button');
		saveTarget.id = 'save';
		document.body.append(saveTarget);
		core.apply([
			listen({ name: 'save', listenAt: '#save', type: 'click', callback: vi.fn() }),
			listen({ name: 'load', listenAt: '#load', type: 'click', callback: vi.fn() }),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: reactAdapter,
				component: Panel
			})
		]);
		await vi.waitFor(() =>
			expect(document.querySelector('#host p')?.textContent).toBe('bound')
		);

		document.querySelector<HTMLButtonElement>('#host #switch')?.click();
		await vi.waitFor(() =>
			expect(document.querySelector('#host p')?.textContent).toBe('waiting')
		);
	});

	it.each([
		'panel',
		'play',
		'missing'
	])('does not resolve %s through the standalone listener hook', async (name) => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const core = createMakoo();
		cores.push(core);
		function Panel() {
			const save = useListener(name);
			return createElement('p', null, save.status);
		}
		core.apply([
			listen({ name: 'save', listenAt: '#save', type: 'click', callback: vi.fn() }),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: reactAdapter,
				component: Panel,
				listeners: [
					listen({
						name: 'play',
						listenAt: '#play',
						type: 'click',
						callback: vi.fn()
					})
				]
			})
		]);
		const panel = core.injection('panel');
		await vi.waitFor(() =>
			expect(panel.lastError).toMatchObject({
				code: 'MAKOO_MOUNT_FAILED',
				cause: expect.objectContaining({
					code: 'MAKOO_INJECTION_NOT_FOUND',
					details: { name }
				})
			})
		);
	});

	it.each([
		['useInjection', () => useInjection()],
		['useAttachedListener', () => useAttachedListener('play')],
		['useListener', () => useListener('late')]
	] as const)('reports %s outside a component mounted by the React adapter', async (_name, useHook) => {
		const uncaught = listenForUncaughtErrors();
		function Panel() {
			useHook();
			return null;
		}
		const container = document.querySelector<HTMLElement>('#host');
		if (!container) throw new Error('Expected the host container');
		const root = createRoot(container);
		root.render(createElement(Panel));
		await vi.waitFor(() => expect(uncaught.errors).toHaveLength(1));
		expect(uncaught.errors[0]).toMatchObject({ code: 'MAKOO_REACT_HOOK_OUTSIDE_COMPONENT' });
		root.unmount();
		uncaught.stop();
	});
});
