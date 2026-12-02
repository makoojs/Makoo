import {
	type ComponentInjection,
	createMakoo,
	inject,
	injectEach,
	type ListenerInjection,
	type ListenerStatus,
	listen,
	type MakooRuntime
} from '@makoojs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, type Ref, reactive, watchEffect } from 'vue';
import { createVueAdapter, useMakooComponent, type VueMakooComponent } from '../src';

function element(selector: string): HTMLElement {
	const target = document.querySelector<HTMLElement>(selector);
	if (!target) throw new Error(`Missing test element: ${selector}`);
	return target;
}

function addButton(id: string): HTMLButtonElement {
	const button = document.createElement('button');
	button.id = id;
	document.body.append(button);
	return button;
}

async function flush(): Promise<void> {
	await Promise.resolve();
	await nextTick();
}

describe('Vue components mounted by core', () => {
	const controls: Array<ComponentInjection | ListenerInjection> = [];
	let core: MakooRuntime;

	function panelInjection(): ComponentInjection {
		const injection = core.injection('panel');
		if (injection.kind !== 'component') throw new Error('Expected a component');
		return injection;
	}

	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		core = createMakoo();
		core.useAdapter(createVueAdapter());
	});

	afterEach(async () => {
		for (const control of controls.splice(0))
			await Promise.resolve(control.remove()).catch(() => {});
		vi.restoreAllMocks();
		document.body.replaceChildren();
	});

	it('rejects component helpers outside a component mounted by the adapter', () => {
		expect(() => useMakooComponent()).toThrow(
			expect.objectContaining({ code: 'MAKOO_VUE_HOOK_OUTSIDE_COMPONENT' })
		);
	});

	it('mounts the selected component with live props and its own component control', async () => {
		const store = reactive({ count: 1 });
		let received: VueMakooComponent | undefined;
		const Panel = defineComponent({
			props: {
				title: { type: String, required: true },
				store: { type: Object, required: true }
			},
			setup(props) {
				received = useMakooComponent();
				return () => h('p', `${props.title}:${(props.store as typeof store).count}`);
			}
		});

		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: 'vue',
				component: Panel,
				props: { title: 'Count', store }
			})
		]);
		controls.push(panelInjection());

		const container = element('#host').firstElementChild;
		expect(container?.textContent).toBe('Count:1');
		expect(received?.stop).toBe(panelInjection().stop);
		expect(received?.status.value).toBe('mounted');
		expect(Object.isFrozen(store)).toBe(false);

		store.count = 2;
		await nextTick();
		expect(container?.textContent).toBe('Count:2');
	});

	it('shows attached listener waiting, binding and local recovery without remounting', async () => {
		let setups = 0;
		const Panel = defineComponent({
			setup() {
				setups += 1;
				const control = useMakooComponent();
				const play = control.attachedListener('play');
				const component = control.status;
				return () => h('p', `${component.value}/${play.value}`);
			}
		});

		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: 'vue',
				component: Panel,
				reinject: true,
				listeners: [
					listen({ name: 'play', listenAt: '#play', type: 'click', callback: vi.fn() })
				]
			})
		]);
		controls.push(panelInjection());
		await nextTick();
		const text = () => element('#host').textContent;
		expect(text()).toBe('mounted/waiting');

		addButton('play');
		await flush();
		expect(text()).toBe('mounted/bound');

		element('#play').remove();
		await flush();
		expect(text()).toBe('mounted/waiting');

		addButton('play');
		await flush();
		expect(text()).toBe('mounted/bound');
		expect(setups).toBe(1);
	});

	it('connects every attached listener before it is selected by name', async () => {
		let received: VueMakooComponent | undefined;
		const Panel = defineComponent({
			setup() {
				const control = useMakooComponent();
				received = control;
				return () =>
					h(
						'p',
						`${control.attachedListener('play').value}/${control.attachedListener('mute').value}`
					);
			}
		});
		core.apply([
			listen({ name: 'external', listenAt: '#host', type: 'click', callback: vi.fn() }),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: 'vue',
				component: Panel,
				listeners: ['play', 'mute'].map((name) =>
					listen({ name, listenAt: `#${name}`, type: 'click', callback: vi.fn() })
				)
			})
		]);
		controls.push(panelInjection(), core.listener('external'));
		await nextTick();
		expect(element('#host').textContent).toBe('waiting/waiting');
		addButton('mute');
		await flush();
		expect(element('#host').textContent).toBe('waiting/bound');
		addButton('play');
		await flush();
		expect(element('#host').textContent).toBe('bound/bound');
		expect(received?.attachedListener('play')).toBe(received?.attachedListener('play'));
		expect(() => received?.attachedListener('external')).toThrow(
			expect.objectContaining({ code: 'MAKOO_VUE_LISTENER_NOT_FOUND' })
		);
	});

	it('releases the old instance subscription when the component stops itself and restarts externally', async () => {
		const snapshots: Ref<ListenerStatus>[] = [];
		const Panel = defineComponent({
			setup() {
				const control = useMakooComponent();
				const play = control.attachedListener('play');
				snapshots.push(play);
				return () =>
					h('button', { class: 'close', onClick: () => control.stop() }, play.value);
			}
		});
		addButton('play');

		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: 'vue',
				component: Panel,
				reinject: true,
				listeners: [
					listen({ name: 'play', listenAt: '#play', type: 'click', callback: vi.fn() })
				]
			})
		]);
		const panel = panelInjection();
		controls.push(panel);
		const view = panel.attachedListeners.play;
		expect(view).toBeDefined();
		await nextTick();
		expect(element('#host .close').textContent).toBe('bound');

		element('#host .close').click();
		await vi.waitFor(() => expect(panel.status).toBe('idle'));
		expect(element('#host').childElementCount).toBe(0);
		const oldSnapshot = snapshots[0]?.value;

		panel.start();
		await nextTick();
		expect(snapshots).toHaveLength(2);
		expect(panel.attachedListeners.play).toBe(view);
		expect(element('#host .close').textContent).toBe('bound');
		expect(snapshots[1]?.value).toBe(view?.status);

		element('#play').remove();
		await flush();
		expect(snapshots[0]?.value).toBe(oldSnapshot);
		expect(snapshots[1]?.value).toBe('waiting');
	});

	it('blocks restart and removal when a failed Vue mount leaves component resources', async () => {
		const cause = new Error('child setup failed');
		const store = reactive({ count: 0 });
		const effect = vi.fn();
		const watchers: (() => void)[] = [];
		const Child = defineComponent({
			setup() {
				throw cause;
			}
		});
		const Panel = defineComponent({
			setup() {
				watchers.push(watchEffect(() => effect(store.count)));
				return () => h(Child);
			}
		});

		try {
			core.apply([
				inject({ name: 'panel', injectAt: '#host', adapter: 'vue', component: Panel })
			]);
			const panel = panelInjection();
			controls.push(panel);
			await vi.waitFor(() => expect(panel.status).toBe('failed'));

			const diagnostic = panel.lastError;
			expect(diagnostic).toMatchObject({
				code: 'MAKOO_INJECTION_CLEANUP_FAILED',
				errors: expect.arrayContaining([
					expect.objectContaining({ code: 'MAKOO_MOUNT_FAILED', cause }),
					expect.objectContaining({ code: 'MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED' })
				])
			});
			// Cleanup failure locks only the host element; restarting skips it and waits.
			panel.start();
			expect(panel.status).toBe('waiting');
			panel.stop();
			expect(panel.status).toBe('idle');
			expect(element('#host').childElementCount).toBe(0);
			expect(effect).toHaveBeenCalledTimes(1);
		} finally {
			// Vue did not complete the mount, so the test must release its own effects.
			for (const stop of watchers) stop();
		}
	});

	it('controls a standalone listener and leaves it running when the component stops', async () => {
		let received: VueMakooComponent | undefined;
		const Panel = defineComponent({
			setup() {
				const control = useMakooComponent();
				received = control;
				const save = control.listener('save');
				return () => h('p', save.status.value);
			}
		});
		core.apply([
			listen({ name: 'save', listenAt: '#save', type: 'click', callback: vi.fn() }),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: 'vue',
				component: Panel,
				listeners: [
					listen({ name: 'play', listenAt: '#play', type: 'click', callback: vi.fn() })
				]
			})
		]);
		controls.push(panelInjection(), core.listener('save'));
		await nextTick();
		const save = received?.listener('save');
		expect(save?.stop).toBe(core.listener('save').stop);
		expect(save?.status).toBe(received?.listener('save').status);
		expect(element('#host').textContent).toBe('waiting');
		for (const name of ['panel', 'play', 'missing']) {
			expect(() => received?.listener(name)).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
		}

		save?.stop();
		await nextTick();
		expect(save?.status.value).toBe('idle');
		expect(core.listener('save').status).toBe('idle');
		save?.start();
		await flush();
		expect(core.listener('save').status).toBe('waiting');

		panelInjection().stop();
		expect(core.listener('save').status).toBe('waiting');
	});

	it('keeps one status ref when a standalone listener is replaced', async () => {
		let received: VueMakooComponent | undefined;
		const Panel = defineComponent({
			setup() {
				const control = useMakooComponent();
				received = control;
				const save = control.listener('save');
				return () => h('p', save.status.value);
			}
		});
		const declaration = listen({
			name: 'save',
			listenAt: '#save',
			type: 'click',
			callback: vi.fn()
		});
		core.apply([
			declaration,
			inject({ name: 'panel', injectAt: '#host', adapter: 'vue', component: Panel })
		]);
		controls.push(panelInjection(), core.listener('save'));
		await nextTick();
		const status = received?.listener('save').status;
		const previous = received?.listener('save');
		addButton('save');
		await flush();
		expect(status?.value).toBe('bound');

		previous?.remove();
		await nextTick();
		expect(status?.value).toBe('idle');
		core.apply([declaration]);
		controls.push(core.listener('save'));
		const replacement = received?.listener('save');
		expect(replacement?.stop).toBe(core.listener('save').stop);
		expect(replacement?.stop).not.toBe(previous?.stop);
		expect(replacement?.status).toBe(status);
		expect(status?.value).toBe('bound');
	});

	it('reports a throwing Vue unmount as cleanup failure', async () => {
		const cause = new Error('unmounted hook failed');
		const Panel = defineComponent({
			setup() {
				return () => h('p', 'panel');
			},
			unmounted() {
				throw cause;
			}
		});
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: 'vue', component: Panel })
		]);
		const panel = panelInjection();
		controls.push(panel);

		panel.stop();
		expect(panel.status).toBe('failed');
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED', cause })]
		});
		panel.start();
		expect(panel.status).toBe('waiting');
	});

	it('mounts injectEach children with child controls and status', async () => {
		const controlsSeen: VueMakooComponent[] = [];
		const Badge = defineComponent({
			setup() {
				const control = useMakooComponent();
				controlsSeen.push(control);
				return () => h('span', `${control.name}:${control.status.value}`);
			}
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '#host', adapter: 'vue', component: Badge })
		]);
		const badges = core.injection('badges');
		if (badges.kind !== 'component-each') throw new Error('Expected component-each');
		await nextTick();

		expect(badges.children).toHaveLength(1);
		expect(controlsSeen).toHaveLength(1);
		const control = controlsSeen[0];
		if (!control) throw new Error('Expected child control');
		expect(control.name).toBe('badges#0');
		expect('start' in control).toBe(false);
		expect('remove' in control).toBe(false);
		expect(control.status.value).toBe('mounted');
		expect(() => control.attachedListener('play')).toThrow(
			expect.objectContaining({ code: 'MAKOO_VUE_LISTENER_NOT_FOUND' })
		);
		control.stop();
		expect(badges.children).toHaveLength(0);
		badges.remove();
	});
});
