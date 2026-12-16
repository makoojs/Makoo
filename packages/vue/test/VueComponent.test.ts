import {
	type ComponentInjection,
	createMakoo,
	inject,
	injectEach,
	listen,
	type MakooRuntime
} from '@makoojs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, reactive, watchEffect } from 'vue';
import { useAttachedListener, vueAdapter } from '../src';
import { disposeAndWait } from './utils/disposeAndWait';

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
	const cores: MakooRuntime[] = [];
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
		cores.push(core);
	});

	afterEach(async () => {
		await Promise.all(cores.splice(0).map(disposeAndWait));
		vi.restoreAllMocks();
		document.body.replaceChildren();
	});

	it('mounts the selected component with live props and a reactive store', async () => {
		const store = reactive({ count: 1 });
		const Panel = defineComponent({
			props: {
				title: { type: String, required: true },
				store: { type: Object, required: true }
			},
			setup(props) {
				return () => h('p', `${props.title}:${(props.store as typeof store).count}`);
			}
		});

		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: vueAdapter,
				component: Panel,
				props: { title: 'Count', store }
			})
		]);
		const container = element('#host').firstElementChild;
		expect(container?.textContent).toBe('Count:1');
		await vi.waitFor(() => expect(panelInjection().status).toBe('mounted'), { interval: 1 });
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
				const play = useAttachedListener('play');
				return () => h('p', play.status.value);
			}
		});

		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: vueAdapter,
				component: Panel,
				reinject: true,
				listeners: [
					listen({ name: 'play', listenAt: '#play', type: 'click', callback: vi.fn() })
				]
			})
		]);
		const text = () => element('#host').textContent;
		await nextTick();
		expect(text()).toBe('idle');
		await vi.waitFor(() => expect(panelInjection().status).toBe('mounted'), { interval: 1 });
		await vi.waitFor(() => expect(text()).toBe('waiting'), { interval: 1 });
		expect(panelInjection().status).toBe('mounted');

		addButton('play');
		await flush();
		expect(text()).toBe('bound');
		expect(panelInjection().status).toBe('mounted');

		element('#play').remove();
		await flush();
		expect(text()).toBe('waiting');
		expect(panelInjection().status).toBe('mounted');

		addButton('play');
		await flush();
		expect(text()).toBe('bound');
		expect(panelInjection().status).toBe('mounted');
		expect(setups).toBe(1);
	});

	it('releases partial Vue setup resources and allows retry after a handled mount error', async () => {
		const cause = new Error('child setup failed');
		const store = reactive({ count: 0 });
		const effect = vi.fn();
		const watchers: (() => void)[] = [];
		let shouldThrow = true;
		const Child = defineComponent({
			setup() {
				if (shouldThrow) throw cause;
				return () => h('p', 'child');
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
				inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
			]);
			const panel = panelInjection();
			await vi.waitFor(() => expect(panel.status).toBe('failed'));

			expect(panel.lastError).toMatchObject({ code: 'MAKOO_MOUNT_FAILED', cause });
			expect(element('#host').childElementCount).toBe(0);
			expect(effect).toHaveBeenCalledTimes(1);
			store.count += 1;
			await nextTick();
			expect(effect).toHaveBeenCalledTimes(1);
			shouldThrow = false;
			panel.start();
			await vi.waitFor(() => expect(panel.status).toBe('mounted'));
			expect(element('#host').textContent).toBe('child');
			expect(effect).toHaveBeenCalledTimes(2);
			panel.stop();
			await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
			expect(element('#host').childElementCount).toBe(0);
		} finally {
			// Safety net so a cleanup regression cannot leak effects into later tests.
			for (const stop of watchers) stop();
		}
	});

	it('mounts injectEach children with status and removes them through core', async () => {
		const Badge = defineComponent({
			setup() {
				return () => h('span', 'badge');
			}
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '#host', adapter: vueAdapter, component: Badge })
		]);
		const badges = core.injection('badges');
		if (badges.kind !== 'component-each') throw new Error('Expected component-each');
		await nextTick();

		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		expect(badges.children[0]?.status).toBe('mounted');
		expect(element('#host').textContent).toBe('badge');
		const child = badges.children[0];
		if (!child) throw new Error('Expected a Child injection');
		child.stop();
		await vi.waitFor(() => expect(child.status).toBe('idle'), { interval: 1 });
		expect(badges.children).toHaveLength(0);
		badges.remove();
	});
});
