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
import { type ComponentType, h, render } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	type PreactMountRoot,
	preactAdapter,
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

describe('Preact hook subscriptions at the adapter boundary', () => {
	const adapter = preactAdapter;
	const roots: PreactMountRoot[] = [];
	let componentState: ReturnType<typeof stateSource<ComponentStatus>>;
	let playState: ReturnType<typeof stateSource<ListenerStatus>>;
	let muteState: ReturnType<typeof stateSource<ListenerStatus>>;
	let lateState: ReturnType<typeof stateSource<ListenerStatus>>;
	let lateListener: ListenerInjection;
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

	async function mount(component: ComponentType): Promise<PreactMountRoot> {
		let root!: PreactMountRoot;
		await act(async () => {
			root = await adapter.mount({
				component,
				props: undefined,
				container,
				injection,
				listener: () => lateListener
			});
			roots.push(root);
		});
		return root;
	}

	beforeEach(() => {
		container = document.createElement('div');
		document.body.append(container);
		componentState = stateSource<ComponentStatus>('mounted');
		playState = stateSource<ListenerStatus>('waiting');
		muteState = stateSource<ListenerStatus>('waiting');
		lateState = stateSource<ListenerStatus>('waiting');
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
		lateListener = {
			kind: 'listener',
			name: 'late',
			get status() {
				return lateState.view.getSnapshot();
			},
			lastError: undefined,
			start() {},
			stop() {},
			remove() {},
			subscribe: lateState.view.subscribe
		};
	});
	afterEach(async () => {
		await act(async () => {
			for (const root of roots.splice(0)) await adapter.unmount(root);
		});
		container.remove();
	});

	it('keeps the injection object stable across local renders without subscribing to any state', async () => {
		const received: MountedInjection[] = [];
		function Panel() {
			const actions = useInjection();
			const [count, setCount] = useState(0);
			received.push(actions);
			return h('button', { type: 'button', onClick: () => setCount(count + 1) }, count);
		}
		await mount(Panel);
		expect(componentState.subscriptions).toBe(0);
		expect(playState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(0);
		await act(async () => {
			componentState.publish('waiting');
			playState.publish('bound');
		});
		expect(container.textContent).toBe('0');
		await act(async () => container.querySelector('button')?.click());
		expect(container.textContent).toBe('1');
		expect(received.at(-1)).toBe(received[0]);
	});

	it('renders each sibling consumer with its own attached listener status', async () => {
		function Play() {
			const listenerStatus = useAttachedListener('play');
			return h('p', { id: 'play-status' }, listenerStatus.status);
		}
		function Mute() {
			const listenerStatus = useAttachedListener('mute');
			return h('p', { id: 'mute-status' }, listenerStatus.status);
		}
		await mount(() => h('div', null, h(Play, null), h(Mute, null)));
		expect(container.querySelector('#play-status')?.textContent).toBe('waiting');
		expect(container.querySelector('#mute-status')?.textContent).toBe('waiting');
		await act(async () => muteState.publish('bound'));
		expect(container.querySelector('#play-status')?.textContent).toBe('waiting');
		expect(container.querySelector('#mute-status')?.textContent).toBe('bound');
		await act(async () => playState.publish('bound'));
		expect(container.querySelector('#play-status')?.textContent).toBe('bound');
		expect(container.querySelector('#mute-status')?.textContent).toBe('bound');
	});

	it('releases the previous listener when the name changes', async () => {
		function Panel() {
			const [name, setName] = useState('play');
			const listenerStatus = useAttachedListener(name);
			return h(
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

	it('shows a status published in the layout effect before passive subscription', async () => {
		function Panel() {
			const listenerStatus = useAttachedListener('play');
			useLayoutEffect(() => {
				playState.publish('bound');
			}, []);
			return h('p', null, listenerStatus.status);
		}
		await mount(Panel);
		expect(container.textContent).toBe('bound');
		expect(playState.subscriptions).toBe(1);
	});

	it('releases every subscription when the component unmounts', async () => {
		function Panel() {
			useAttachedListener('play');
			useAttachedListener('mute');
			useListener('late');
			return null;
		}

		const root = await mount(Panel);
		expect(playState.subscriptions).toBe(1);
		expect(muteState.subscriptions).toBe(1);
		expect(lateState.subscriptions).toBe(2);
		await act(async () => adapter.unmount(root));
		roots.splice(roots.indexOf(root), 1);
		expect(playState.subscriptions).toBe(0);
		expect(muteState.subscriptions).toBe(0);
		expect(lateState.subscriptions).toBe(0);
	});
});

describe('Preact hook API', () => {
	const cores: MakooRuntime[] = [];

	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
	});
	afterEach(async () => {
		await Promise.all(cores.splice(0).map(disposeAndWait));
		document.body.replaceChildren();
		vi.restoreAllMocks();
	});

	it('removes a top-level component from inside Preact', async () => {
		const core = createMakoo();
		cores.push(core);
		let received: InjectionView | undefined;
		function Panel() {
			const view = useInjection() as InjectionView;
			received = view;
			return h('button', { type: 'button', onClick: view.remove }, 'remove');
		}
		await act(async () => {
			core.apply([
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: preactAdapter,
					component: Panel
				})
			]);
		});
		const injection = core.injection('panel');
		if (injection.kind !== 'component') throw new Error('Expected a component injection');

		expect(received).toMatchObject({ kind: 'component', name: 'panel' });
		expect(Object.keys(received ?? {}).sort()).toEqual(['kind', 'name', 'remove', 'stop']);

		await act(async () => {
			document.querySelector<HTMLButtonElement>('#host button')?.click();
		});
		expect(() => injection.start()).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
		);
		await vi.waitFor(
			() => expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0),
			{ interval: 1 }
		);
	});

	it('returns only the Child stop command and stops that Child from inside Preact', async () => {
		const core = createMakoo();
		cores.push(core);
		let received:
			| (Pick<InjectionView, 'kind' | 'name' | 'stop'> & { remove?: never })
			| undefined;
		function Badge() {
			const view = useInjection() as typeof received;
			received = view ?? undefined;
			return h('button', { type: 'button', onClick: view?.stop }, 'stop');
		}
		await act(async () => {
			core.apply([
				injectEach({
					name: 'badges',
					injectAt: '#host',
					adapter: preactAdapter,
					component: Badge
				})
			]);
		});
		const each = core.injection('badges');
		if (each.kind !== 'component-each') throw new Error('Expected a component-each');
		await vi.waitFor(() => expect(each.children).toHaveLength(1), { interval: 1 });
		const child = each.children[0];
		if (!child) throw new Error('Expected a Child injection');

		expect(received).toMatchObject({ kind: 'component-child', name: 'badges#0' });
		expect(Object.keys(received ?? {}).sort()).toEqual(['kind', 'name', 'stop']);

		await act(async () => {
			document.querySelector<HTMLButtonElement>('#host button')?.click();
		});
		await vi.waitFor(() => expect(each.children).toHaveLength(0), { interval: 1 });
	});

	it('rejects a missing attached listener in a component', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const missingCore = createMakoo();
		cores.push(missingCore);
		function MissingListener() {
			useAttachedListener('missing');
			return null;
		}
		await act(async () => {
			missingCore.apply([
				inject({
					name: 'missing-panel',
					injectAt: '#host',
					adapter: preactAdapter,
					component: MissingListener
				})
			]);
		});
		const missing = missingCore.injection('missing-panel');
		await vi.waitFor(
			() =>
				expect(missing.lastError?.cause).toMatchObject({
					code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
					details: { name: 'missing-panel', listener: 'missing' }
				}),
			{ interval: 1 }
		);
	});

	it('rejects attached listener lookup from an Each Child', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const childCore = createMakoo();
		cores.push(childCore);
		const notices: ObservationNotice[] = [];
		childCore.observe((notice) => notices.push(notice));
		function Child() {
			useAttachedListener('play');
			return null;
		}
		await act(async () => {
			childCore.apply([
				injectEach({
					name: 'badges',
					injectAt: '#host',
					adapter: preactAdapter,
					component: Child
				})
			]);
		});
		const each = childCore.injection('badges');
		if (each.kind !== 'component-each') throw new Error('Expected a component-each');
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
		await act(async () => {
			standaloneCore.apply([
				inject({
					name: 'external-panel',
					injectAt: '#host',
					adapter: preactAdapter,
					component: StandaloneListener
				})
			]);
		});
		const externalPanel = standaloneCore.injection('external-panel');
		await vi.waitFor(
			() =>
				expect(externalPanel.lastError?.cause).toMatchObject({
					code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
					details: { name: 'external-panel', listener: 'external' }
				}),
			{ interval: 1 }
		);
	});

	it('exposes standalone listener commands and status through timeout and recovery', async () => {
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
		function Panel() {
			const view = useListener('late');
			received = view;
			return h('p', null, `${view.status}:${view.lastError?.code ?? 'none'}`);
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
					adapter: preactAdapter,
					component: Panel
				})
			]);
		});
		const listener = core.listener('late');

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

		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 40));
		});
		expect(listener.status).toBe('failed');
		expect(listener.lastError).toMatchObject({ code: 'MAKOO_TARGET_WAIT_TIMEOUT' });
		expect(document.querySelector('#host p')?.textContent).toBe(
			'failed:MAKOO_TARGET_WAIT_TIMEOUT'
		);

		await act(async () => {
			const target = document.createElement('button');
			target.id = 'late';
			document.body.append(target);
			received?.start();
		});
		expect(listener.status).toBe('bound');
		expect(listener.lastError).toBeUndefined();
		expect(document.querySelector('#host p')?.textContent).toBe('bound:none');
	});

	it('renders current listener statuses after a component restarts', async () => {
		const core = createMakoo();
		cores.push(core);
		function Panel() {
			const attached = useAttachedListener('play');
			const standalone = useListener('late');
			return h('p', null, `${attached.status}/${standalone.status}`);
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
					adapter: preactAdapter,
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
		expect(document.querySelector('#host p')?.textContent).toBe('idle/waiting');
		await vi.waitFor(
			() => expect(document.querySelector('#host p')?.textContent).toBe('waiting/waiting'),
			{ interval: 1 }
		);

		await act(async () => component.stop());
		await vi.waitFor(
			() => expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0),
			{ interval: 1 }
		);

		await act(async () => {
			const playTarget = document.createElement('button');
			playTarget.id = 'play';
			document.body.append(playTarget);
			const lateTarget = document.createElement('button');
			lateTarget.id = 'late';
			document.body.append(lateTarget);
			await vi.waitFor(() => expect(standalone.status).toBe('bound'));
		});
		expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0);

		await act(async () => {
			component.start();
			await vi.waitFor(() => expect(component.attachedListeners.play?.status).toBe('bound'));
		});
		await vi.waitFor(() =>
			expect(document.querySelector('#host p')?.textContent).toBe('bound/bound')
		);
	});

	it('keeps following the removed standalone listener after a same-name replacement', async () => {
		const core = createMakoo();
		cores.push(core);
		let saveStop: (() => void) | undefined;
		function Panel() {
			const [, render] = useState(0);
			const save = useListener('save');
			saveStop = save.stop;
			return h(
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
					adapter: preactAdapter,
					component: Panel
				})
			]);
		});
		await act(async () => {
			const target = document.createElement('button');
			target.id = 'save';
			document.body.append(target);
		});
		expect(document.querySelector<HTMLElement>('#host')?.textContent).toBe('bound');
		await act(async () => {
			core.listener('save').remove();
			core.apply([declaration]);
		});
		await act(async () => document.querySelector<HTMLButtonElement>('#host button')?.click());
		await act(async () => saveStop?.());
		expect(core.listener('save').status).toBe('bound');
		expect(document.querySelector<HTMLElement>('#host')?.textContent).toBe('idle');
	});

	it('looks up the standalone listener again when the name changes', async () => {
		const core = createMakoo();
		cores.push(core);
		function Panel() {
			const [name, setName] = useState('save');
			const listener = useListener(name);
			return h(
				'div',
				null,
				h('p', null, listener.status),
				h('button', { id: 'switch', type: 'button', onClick: () => setName('load') })
			);
		}
		const save = listen({
			name: 'save',
			listenAt: '#save',
			type: 'click',
			callback: vi.fn()
		});
		const load = listen({
			name: 'load',
			listenAt: '#load',
			type: 'click',
			callback: vi.fn()
		});
		await act(async () => {
			core.apply([
				save,
				load,
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: preactAdapter,
					component: Panel
				})
			]);
		});
		await act(async () => {
			const target = document.createElement('button');
			target.id = 'save';
			document.body.append(target);
		});
		await vi.waitFor(() =>
			expect(document.querySelector('#host p')?.textContent).toBe('bound')
		);

		await act(async () => document.querySelector<HTMLButtonElement>('#host #switch')?.click());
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
			return h('p', null, save.status);
		}
		await act(async () => {
			core.apply([
				listen({ name: 'save', listenAt: '#save', type: 'click', callback: vi.fn() }),
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: preactAdapter,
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
		});
		const injection = core.injection('panel');
		await vi.waitFor(
			() =>
				expect(injection.lastError?.cause).toMatchObject({
					code: 'MAKOO_INJECTION_NOT_FOUND',
					details: { name }
				}),
			{ interval: 1 }
		);
	});

	it.each([
		['useInjection', () => useInjection()],
		['useAttachedListener', () => useAttachedListener('play')],
		['useListener', () => useListener('late')]
	] as const)('rejects %s outside a component mounted by the Preact adapter', async (_name, useHook) => {
		function Panel() {
			useHook();
			return null;
		}
		const container = document.querySelector<HTMLElement>('#host');
		if (!container) throw new Error('Expected the host container');
		expect(() => render(h(Panel, null), container)).toThrow(
			expect.objectContaining({ code: 'MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT' })
		);
	});
});
