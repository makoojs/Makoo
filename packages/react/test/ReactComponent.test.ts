import {
	type AdapterMountParams,
	type ComponentInjection,
	createMakoo,
	inject,
	injectEach,
	type ListenerInjection,
	type ListenerStatus,
	type ListenerView,
	listen,
	type MakooRuntime
} from '@makoojs/core';
import { act, createElement, useEffect, useState } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	type ReactMountAdapter,
	reactAdapter,
	useAttachedListenerStatus,
	useComponentCommand,
	useComponentStatus,
	useListener
} from '../src';

type ActEnvironment = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
type ComponentControls = Pick<ComponentInjection, 'name' | 'remove' | 'start' | 'stop'>;

function element(selector: string): HTMLElement {
	const target = document.querySelector<HTMLElement>(selector);
	if (!target) throw new Error(`Missing test element: ${selector}`);
	return target;
}

function addButton(id: string): void {
	const button = document.createElement('button');
	button.id = id;
	document.body.append(button);
}

const playListener = () =>
	listen({ name: 'play', listenAt: '#play', type: 'click', callback: vi.fn() });

describe('React components mounted by core', () => {
	const controls: Array<ComponentInjection | ListenerInjection> = [];
	let core: MakooRuntime;

	function panelInjection(): ComponentInjection {
		const injection = core.injection('panel');
		if (injection.kind !== 'component') throw new Error('Expected a component');
		return injection;
	}

	function isComponentInjection(
		injection: AdapterMountParams['injection']
	): injection is ComponentInjection {
		return injection.kind === 'component';
	}

	function componentCommandOf(
		command: ReturnType<typeof useComponentCommand>
	): ComponentControls {
		if (!('start' in command)) throw new Error('Expected a component');
		return command;
	}

	async function applyPanel(
		component: () => unknown,
		reinject = false,
		componentAdapter: ReactMountAdapter = reactAdapter
	): Promise<void> {
		await act(async () => {
			core.apply([
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: componentAdapter,
					component,
					reinject,
					listeners: [playListener()]
				})
			]);
			controls.push(panelInjection());
		});
	}

	beforeAll(() => {
		(globalThis as ActEnvironment).IS_REACT_ACT_ENVIRONMENT = true;
	});

	afterAll(() => {
		(globalThis as ActEnvironment).IS_REACT_ACT_ENVIRONMENT = false;
	});

	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
		core = createMakoo();
	});

	afterEach(async () => {
		await act(async () => {
			for (const control of controls.splice(0))
				await Promise.resolve(control.remove()).catch(() => {});
		});
		vi.restoreAllMocks();
		document.body.replaceChildren();
	});

	it('passes props and the owning control to a real component', async () => {
		let received: ComponentControls | undefined;
		let status: string | undefined;
		function Panel({ title }: { title: string }) {
			received = componentCommandOf(useComponentCommand());
			status = useComponentStatus();
			return createElement('p', null, title);
		}
		await act(async () => {
			core.apply([
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: reactAdapter,
					component: Panel,
					props: { title: 'hello' }
				})
			]);
		});
		controls.push(panelInjection());

		expect(element('#host').textContent).toBe('hello');
		expect(received?.stop).toBe(panelInjection().stop);
		expect(status).toBe('mounted');
	});

	it('connects a same-name replacement to its own control and state only', async () => {
		const received: ComponentControls[] = [];
		function Panel() {
			const control = componentCommandOf(useComponentCommand());
			const play = useAttachedListenerStatus('play');
			received.push(control);
			return createElement('p', null, play);
		}
		addButton('play');
		await applyPanel(Panel);
		const oldPanel = panelInjection();
		const oldView = oldPanel.attachedListeners.play;
		await act(async () => oldPanel.remove());

		await applyPanel(Panel);
		const replacement = panelInjection();
		expect(replacement).not.toBe(oldPanel);
		expect(replacement.attachedListeners.play).not.toBe(oldView);
		expect(received.at(-1)?.stop).toBe(replacement.stop);
		expect(element('#host').textContent).toBe('bound');

		expect(() => oldPanel.start()).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
		);
		await act(async () => oldPanel.stop());
		expect(replacement.status).toBe('mounted');
		expect(element('#host').textContent).toBe('bound');
	});

	it('renders waiting, binding and local recovery with stable snapshots and no remount', async () => {
		let mounts = 0;
		const seen: ListenerStatus[] = [];
		function Panel() {
			const play = useAttachedListenerStatus('play');
			const component = useComponentStatus();
			seen.push(play);
			useEffect(() => {
				mounts += 1;
			}, []);
			return createElement('p', null, `${component}/${play}`);
		}
		await applyPanel(Panel, true);
		const text = () => element('#host').textContent;
		expect(text()).toBe('mounted/waiting');

		await act(async () => addButton('play'));
		expect(text()).toBe('mounted/bound');
		const bound = panelInjection().attachedListeners.play?.status;
		expect(seen.at(-1)).toBe(bound);

		await act(async () => element('#play').remove());
		expect(text()).toBe('mounted/waiting');

		await act(async () => addButton('play'));
		expect(text()).toBe('mounted/bound');
		expect(mounts).toBe(1);
	});

	it('updates only for the selected listener and switches names between renders', async () => {
		let renders = 0;
		function Panel() {
			const [selected, select] = useState('play');
			const listener = useAttachedListenerStatus(selected);
			renders += 1;
			return createElement(
				'button',
				{ type: 'button', className: 'select', onClick: () => select('mute') },
				`${selected}:${listener}`
			);
		}
		await act(async () => {
			core.apply([
				listen({ name: 'external', listenAt: '#host', type: 'click', callback: vi.fn() }),
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: reactAdapter,
					component: Panel,
					listeners: ['play', 'mute'].map((name) =>
						listen({ name, listenAt: `#${name}`, type: 'click', callback: vi.fn() })
					)
				})
			]);
		});
		controls.push(panelInjection(), core.listener('external'));
		expect(element('#host').textContent).toBe('play:waiting');
		const playRenders = renders;
		await act(async () => addButton('mute'));
		expect(renders).toBe(playRenders);
		await act(async () => element('#host .select').click());
		expect(element('#host').textContent).toBe('mute:bound');
		const muteRenders = renders;
		await act(async () => addButton('play'));
		expect(renders).toBe(muteRenders);
	});

	it('does not resolve a standalone listener through the attached listener hook', async () => {
		core.apply([
			listen({ name: 'external', listenAt: '#host', type: 'click', callback: vi.fn() })
		]);
		controls.push(core.listener('external'));
		function Panel() {
			const listener = useAttachedListenerStatus('external');
			return createElement('p', null, listener);
		}
		await expect(applyPanel(Panel)).rejects.toThrow(/Unknown listener/);
	});

	it('drops the old subscription on unmount and connects the component after reinjection', async () => {
		const renders: string[] = [];
		let subscriptions = 0;
		const counted = new WeakMap<ListenerView, ListenerView>();
		function countSubscriptions(view: ListenerView): ListenerView {
			let wrapped = counted.get(view);
			if (!wrapped) {
				wrapped = {
					get status() {
						return view.status;
					},
					get lastError() {
						return view.lastError;
					},
					subscribe(notify) {
						subscriptions += 1;
						const unsubscribe = view.subscribe(notify);
						return () => {
							subscriptions -= 1;
							unsubscribe();
						};
					}
				};
				counted.set(view, wrapped);
			}
			return wrapped;
		}
		core = createMakoo();
		const adapter = reactAdapter;
		const componentAdapter: ReactMountAdapter = {
			...adapter,
			mount(params) {
				const injection = params.injection;
				if (!isComponentInjection(injection)) return adapter.mount(params);
				const wrappedListeners: Record<string, ListenerView | undefined> = {};
				for (const [k, v] of Object.entries(injection.attachedListeners)) {
					if (v) wrappedListeners[k] = countSubscriptions(v);
				}
				return adapter.mount({
					...params,
					injection: {
						kind: 'component',
						name: injection.name,
						get status() {
							return injection.status;
						},
						get lastError() {
							return injection.lastError;
						},
						attachedListeners: wrappedListeners,
						start: injection.start,
						stop: injection.stop,
						remove: injection.remove,
						subscribe: injection.subscribe
					}
				});
			}
		};
		function Panel() {
			const control = useComponentCommand();
			const play = useAttachedListenerStatus('play');
			renders.push(play);
			return createElement(
				'button',
				{ type: 'button', className: 'close', onClick: () => control.stop() },
				play
			);
		}
		addButton('play');
		await applyPanel(Panel, true, componentAdapter);
		const panel = panelInjection();
		const view = panel.attachedListeners.play;
		expect(element('#host .close').textContent).toBe('bound');
		expect(subscriptions).toBe(1);

		await act(async () => element('#host').replaceChildren());
		await vi.waitFor(() => expect(element('#host .close').textContent).toBe('bound'));
		expect(panel.attachedListeners.play).toBe(view);
		expect(subscriptions).toBe(1);

		await act(async () => {
			element('#host .close').click();
			await Promise.resolve();
		});
		await vi.waitFor(() => expect(panel.status).toBe('idle'));
		expect(element('#host').childElementCount).toBe(0);
		expect(subscriptions).toBe(0);
		const rendersAfterStop = renders.length;

		await act(async () => {
			element('#play').remove();
			addButton('play');
		});
		expect(renders).toHaveLength(rendersAfterStop);

		await act(async () => panel.start());
		expect(element('#host .close').textContent).toBe('bound');
		expect(subscriptions).toBe(1);
	});

	it('controls a standalone listener and leaves it running when the component stops', async () => {
		let saveCommand: { stop: () => void; start: () => void } | undefined;
		function Panel() {
			const save = useListener('save');
			saveCommand = save;
			return createElement('p', null, save.status);
		}
		await act(async () => {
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
		});
		controls.push(panelInjection(), core.listener('save'));
		expect(saveCommand?.stop).toBe(core.listener('save').stop);
		expect(element('#host').textContent).toBe('waiting');

		await act(async () => saveCommand?.stop());
		expect(element('#host').textContent).toBe('idle');
		expect(core.listener('save').status).toBe('idle');
		await act(async () => saveCommand?.start());
		expect(core.listener('save').status).toBe('waiting');

		await act(async () => panelInjection().stop());
		expect(core.listener('save').status).toBe('waiting');
	});

	it('reads the replacement standalone listener on the next render', async () => {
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
		controls.push(panelInjection(), core.listener('save'));
		await act(async () => addButton('save'));
		expect(element('#host').textContent).toBe('bound');
		const previousStop = saveStop;
		await act(async () => {
			core.listener('save').remove();
			core.apply([declaration]);
			controls.push(core.listener('save'));
		});
		await act(async () => element('#host button')?.click());
		expect(saveStop).toBe(core.listener('save').stop);
		expect(saveStop).not.toBe(previousStop);
		expect(element('#host').textContent).toBe('bound');
	});

	it.each([
		'panel',
		'play',
		'missing'
	])('does not resolve %s through the standalone listener hook', async (name) => {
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
		controls.push(core.listener('save'), panelInjection());
	});

	it('mounts injectEach children with child controls and status', async () => {
		let receivedCommand: ReturnType<typeof useComponentCommand> | undefined;
		function Badge() {
			const command = useComponentCommand();
			const status = useComponentStatus();
			receivedCommand = command;
			return createElement('span', null, `${command.name}:${status}`);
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
		});
		const badges = core.injection('badges');
		if (badges.kind !== 'component-each') throw new Error('Expected component-each');
		expect(badges.children).toHaveLength(1);
		expect(receivedCommand?.name).toBe('badges#0');
		expect(receivedCommand && 'start' in receivedCommand).toBe(false);
		expect(receivedCommand && 'remove' in receivedCommand).toBe(false);
		expect(element('#host').textContent).toBe('badges#0:mounted');
		await act(async () => {
			receivedCommand?.stop();
		});
		expect(badges.children).toHaveLength(0);
		await act(async () => {
			badges.remove();
		});
	});
});
