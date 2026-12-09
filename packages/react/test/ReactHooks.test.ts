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
	type MountedInjection
} from '@makoojs/core';
import {
	act,
	type ComponentType,
	createElement,
	StrictMode,
	Suspense,
	useLayoutEffect,
	useState
} from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	type ReactMountRoot,
	reactAdapter,
	useAttachedListener,
	useInjection,
	useListener
} from '../src';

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
		await act(async () => {
			roots.push(
				adapter.mount({
					component: () => createElement(StrictMode, null, createElement(component)),
					props: undefined,
					container,
					injection,
					listener: () => ({}) as ListenerInjection
				})
			);
		});
	}

	beforeAll(() => {
		(
			globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
		).IS_REACT_ACT_ENVIRONMENT = true;
	});
	afterAll(() => {
		(
			globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
		).IS_REACT_ACT_ENVIRONMENT = false;
	});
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
		await act(async () => {
			for (const root of roots.splice(0)) adapter.unmount(root);
		});
		expect(componentState.subscriptions).toBe(0);
		expect(playState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(0);
		container.remove();
	});

	it('keeps the injection object stable across local renders without subscribing to any state', async () => {
		const received: MountedInjection[] = [];
		function Panel() {
			const actions = useInjection();
			const [count, setCount] = useState(0);
			received.push(actions);
			return createElement(
				'button',
				{ type: 'button', onClick: () => setCount(count + 1) },
				count
			);
		}
		await mount(Panel);
		expect(componentState.subscriptions).toBe(0);
		expect(playState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(0);
		const initialRenders = received.length;
		await act(async () => {
			componentState.publish('waiting');
			playState.publish('bound');
		});
		expect(received).toHaveLength(initialRenders);
		await act(async () => container.querySelector('button')?.click());
		expect(container.textContent).toBe('1');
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
		await act(async () => muteState.publish('bound'));
		expect(renders.play).toBe(initialRenders.play);
		expect(renders.mute).toBeGreaterThan(initialRenders.mute);
		expect(container.querySelector('#mute-status')?.textContent).toBe('bound');
		const muteRenders = renders.mute;
		await act(async () => playState.publish('bound'));
		expect(renders.play).toBeGreaterThan(initialRenders.play);
		expect(renders.mute).toBe(muteRenders);
		expect(container.querySelector('#play-status')?.textContent).toBe('bound');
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
		await act(async () => muteState.publish('bound'));
		await act(async () => container.querySelector('button')?.click());
		expect(container.textContent).toBe('mute:bound');
		expect(playState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(1);
		await act(async () => muteState.publish('waiting'));
		expect(container.textContent).toBe('mute:waiting');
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
		expect(container.textContent).toBe('bound');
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
		expect(container.textContent).toBe('loading');
		expect(playState.subscriptions).toBe(0);
		await act(async () => {
			playState.publish('bound');
			pending = false;
			resume();
			await ready;
		});
		expect(container.textContent).toBe('bound');
		expect(playState.subscriptions).toBe(1);
	});
});

describe('React hook API', () => {
	const controls: Array<{ remove(): void }> = [];

	beforeAll(() => {
		(
			globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
		).IS_REACT_ACT_ENVIRONMENT = true;
	});
	afterAll(() => {
		(
			globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
		).IS_REACT_ACT_ENVIRONMENT = false;
	});
	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
	});
	afterEach(async () => {
		await act(async () => {
			for (const control of controls.splice(0))
				try {
					control.remove();
				} catch {}
		});
		document.body.replaceChildren();
	});

	it('returns top-level component commands and stops the component from inside React', async () => {
		const core = createMakoo();
		let received: InjectionView | undefined;
		function Panel() {
			const view = useInjection() as InjectionView;
			received = view;
			return createElement('button', { type: 'button', onClick: view.stop }, 'stop');
		}
		await act(async () => {
			core.apply([
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: reactAdapter,
					component: Panel
				})
			]);
			controls.push(core.injection('panel'));
		});
		const injection = core.injection('panel');
		if (injection.kind !== 'component') throw new Error('Expected a component injection');

		expect(Object.keys(received ?? {}).sort()).toEqual(['kind', 'name', 'remove', 'stop']);
		expect(received?.kind).toBe('component');
		expect(received?.name).toBe('panel');
		expect(received?.stop).toBe(injection.stop);
		expect(received?.remove).toBe(injection.remove);

		await act(async () => {
			document.querySelector<HTMLButtonElement>('#host button')?.click();
		});
		expect(injection.status).toBe('idle');
		expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0);
	});

	it('returns only the Child stop command and stops that Child from inside React', async () => {
		const core = createMakoo();
		let received:
			| (Pick<InjectionView, 'kind' | 'name' | 'stop'> & { remove?: never })
			| undefined;
		function Badge() {
			const view = useInjection() as typeof received;
			received = view ?? undefined;
			return createElement('button', { type: 'button', onClick: view?.stop }, 'stop');
		}
		await act(async () => {
			core.apply([
				injectEach({
					name: 'badges',
					injectAt: '#host',
					adapter: reactAdapter,
					component: Badge
				})
			]);
			controls.push(core.injection('badges'));
		});
		const each = core.injection('badges');
		if (each.kind !== 'component-each') throw new Error('Expected a component-each');
		const child = each.children[0];
		if (!child) throw new Error('Expected a Child injection');

		expect(Object.keys(received ?? {}).sort()).toEqual(['kind', 'name', 'stop']);
		expect(received).toMatchObject({ kind: 'component-child', name: 'badges#0' });
		expect(received?.stop).toBe(child.stop);

		await act(async () => {
			document.querySelector<HTMLButtonElement>('#host button')?.click();
		});
		expect(each.children).toHaveLength(0);
	});

	it('rejects missing attached listeners and Child lookups', async () => {
		const missingCore = createMakoo();
		function MissingListener() {
			useAttachedListener('missing');
			return null;
		}
		const missingMount = act(async () => {
			missingCore.apply([
				inject({
					name: 'missing-panel',
					injectAt: '#host',
					adapter: reactAdapter,
					component: MissingListener
				})
			]);
		});
		await expect(missingMount).rejects.toThrow(
			expect.objectContaining({
				code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
				details: { name: 'missing-panel', listener: 'missing' }
			})
		);
		controls.push(missingCore.injection('missing-panel'));

		const childCore = createMakoo();
		function Child() {
			useAttachedListener('play');
			return null;
		}
		const childMount = act(async () => {
			childCore.apply([
				injectEach({
					name: 'badges',
					injectAt: '#host',
					adapter: reactAdapter,
					component: Child
				})
			]);
		});
		await expect(childMount).rejects.toThrow(
			expect.objectContaining({
				code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
				details: { name: 'badges#0', listener: 'play' }
			})
		);
		controls.push(childCore.injection('badges'));

		const standaloneCore = createMakoo();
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
		const standaloneMount = act(async () => {
			standaloneCore.apply([
				inject({
					name: 'external-panel',
					injectAt: '#host',
					adapter: reactAdapter,
					component: StandaloneListener
				})
			]);
		});
		await expect(standaloneMount).rejects.toThrow(
			expect.objectContaining({
				code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
				details: { name: 'external-panel', listener: 'external' }
			})
		);
		controls.push(
			standaloneCore.listener('external'),
			standaloneCore.injection('external-panel')
		);
	});

	it('tracks standalone listener errors through timeout and restart', async () => {
		const core = createMakoo();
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
		await act(async () => {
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
					adapter: reactAdapter,
					component: Panel
				})
			]);
		});
		const listener = core.listener('late');
		const component = core.injection('panel');
		controls.push(listener, component);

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

		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 40));
		});
		expect(listener.status).toBe('failed');
		expect(listener.lastError).toMatchObject({ code: 'MAKOO_TARGET_WAIT_TIMEOUT' });
		expect(component.status).toBe('mounted');
		expect(document.querySelector('#host p')?.textContent).toBe(
			'failed:MAKOO_TARGET_WAIT_TIMEOUT'
		);
		expect(snapshots).toContain('failed:MAKOO_TARGET_WAIT_TIMEOUT');

		await act(async () => {
			const target = document.createElement('button');
			target.id = 'late';
			document.body.append(target);
			received?.start();
		});
		expect(listener.status).toBe('bound');
		expect(listener.lastError).toBeUndefined();
		expect(document.querySelector('#host p')?.textContent).toBe('bound:none');

		await act(async () => component.stop());
		expect(listener.status).toBe('bound');
	});

	it('stops updating after unmount and reconnects after restart', async () => {
		const core = createMakoo();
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
		await act(async () => {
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
		});

		const component = core.injection('panel');
		const standalone = core.listener('late');
		if (component.kind !== 'component') throw new Error('Expected a component injection');
		controls.push(standalone, component);
		expect(lastAttachedStatus).toBe('waiting');
		expect(lastStandaloneStatus).toBe('waiting');

		await act(async () => component.stop());
		expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0);
		const rendersAfterUnmount = renderCount;
		const attachedStatusAfterUnmount = lastAttachedStatus;
		const standaloneStatusAfterUnmount = lastStandaloneStatus;

		await act(async () => {
			const playTarget = document.createElement('button');
			playTarget.id = 'play';
			document.body.append(playTarget);
			const lateTarget = document.createElement('button');
			lateTarget.id = 'late';
			document.body.append(lateTarget);
			await vi.waitFor(() => expect(standalone.status).toBe('bound'));
		});
		expect(renderCount).toBe(rendersAfterUnmount);
		expect(lastAttachedStatus).toBe(attachedStatusAfterUnmount);
		expect(lastStandaloneStatus).toBe(standaloneStatusAfterUnmount);

		await act(async () => {
			component.start();
			await vi.waitFor(() => expect(component.attachedListeners.play?.status).toBe('bound'));
		});
		await vi.waitFor(() => {
			expect(lastAttachedStatus).toBe('bound');
			expect(lastStandaloneStatus).toBe('bound');
		});
		expect(renderCount).toBeGreaterThan(rendersAfterUnmount);
		expect(document.querySelector('#host p')?.textContent).toBe('bound/bound');
	});

	it('reads the replacement standalone listener on the next render', async () => {
		const core = createMakoo();
		let saveStop: (() => void) | undefined;
		function Panel() {
			const [, render] = useState(0);
			const save = useListener('save');
			saveStop = save.stop;
			return createElement(
				'button',
				{ type: 'button', onClick: () => render((count) => count + 1) },
				save.status
			);
		}
		const declaration = listen({
			name: 'save',
			listenAt: '#save',
			type: 'click',
			callback: vi.fn()
		});
		await act(async () => {
			core.apply([
				declaration,
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: reactAdapter,
					component: Panel
				})
			]);
		});
		controls.push(core.injection('panel'), core.listener('save'));
		await act(async () => {
			const target = document.createElement('button');
			target.id = 'save';
			document.body.append(target);
		});
		expect(document.querySelector<HTMLElement>('#host')?.textContent).toBe('bound');
		const previousStop = saveStop;
		await act(async () => {
			core.listener('save').remove();
			core.apply([declaration]);
			controls.push(core.listener('save'));
		});
		await act(async () => document.querySelector<HTMLButtonElement>('#host button')?.click());
		expect(saveStop).toBe(core.listener('save').stop);
		expect(saveStop).not.toBe(previousStop);
		expect(document.querySelector<HTMLElement>('#host')?.textContent).toBe('bound');
	});

	it.each([
		'panel',
		'play',
		'missing'
	])('does not resolve %s through the standalone listener hook', async (name) => {
		const core = createMakoo();
		function Panel() {
			const save = useListener(name);
			return createElement('p', null, save.status);
		}
		await expect(
			act(async () => {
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
			})
		).rejects.toThrow(expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' }));
		controls.push(core.listener('save'), core.injection('panel'));
	});

	it.each([
		['useInjection', () => useInjection()],
		['useAttachedListener', () => useAttachedListener('play')],
		['useListener', () => useListener('late')]
	] as const)('rejects %s outside a component mounted by the React adapter', async (_name, useHook) => {
		function Panel() {
			useHook();
			return null;
		}
		const container = document.querySelector<HTMLElement>('#host');
		if (!container) throw new Error('Expected the host container');
		const root = createRoot(container);
		await expect(act(async () => root.render(createElement(Panel)))).rejects.toThrow(
			expect.objectContaining({ code: 'MAKOO_REACT_HOOK_OUTSIDE_COMPONENT' })
		);
		await act(async () => root.unmount());
	});
});
