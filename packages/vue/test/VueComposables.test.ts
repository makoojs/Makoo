import { createMakoo, inject, injectEach, listen } from '@makoojs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, watchEffect } from 'vue';
import * as vueHooks from '../src';
import { VuePlugin, vueAdapter } from '../src';

type InjectionView = {
	kind: string;
	name: string;
	stop: () => void;
	remove: () => void;
};

type CommandView = {
	kind: string;
	name: string;
	stop: () => void;
	remove: () => void;
};

describe('Vue hook API', () => {
	const controls: Array<{ remove(): void }> = [];

	afterEach(() => {
		for (const control of controls.splice(0))
			try {
				control.remove();
			} catch {}
		vi.useRealTimers();
		document.body.replaceChildren();
	});

	it('returns the component commands and stops the component from inside its app', () => {
		document.body.innerHTML = '<section id="host"></section>';
		const core = createMakoo();
		let received: InjectionView | undefined;
		const Panel = defineComponent({
			setup() {
				const view = vueHooks.useInjection() as InjectionView;
				received = view;
				return () => h('button', { onClick: view.stop }, 'stop');
			}
		});
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const injection = core.injection('panel');
		if (injection.kind !== 'component') throw new Error('Expected a component injection');
		controls.push(injection);

		expect(Object.keys(received ?? {}).sort()).toEqual(['kind', 'name', 'remove', 'stop']);
		expect(received?.kind).toBe('component');
		expect(received?.name).toBe('panel');
		expect(received?.stop).toBe(injection.stop);
		expect(received?.remove).toBe(injection.remove);

		document.querySelector<HTMLButtonElement>('#host button')?.click();
		expect(injection.status).toBe('idle');
		expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0);
	});

	it('returns only the Child stop command and stops that Child from inside its app', () => {
		document.body.innerHTML = '<section class="badge"></section>';
		const core = createMakoo();
		let received: InjectionView | undefined;
		const Badge = defineComponent({
			setup() {
				const view = vueHooks.useInjection() as InjectionView;
				received = view;
				return () => h('button', { onClick: view.stop }, 'stop');
			}
		});
		core.apply([
			injectEach({
				name: 'badges',
				injectAt: '.badge',
				adapter: vueAdapter,
				component: Badge
			})
		]);
		const each = core.injection('badges');
		if (each.kind !== 'component-each') throw new Error('Expected a component-each injection');
		const child = each.children[0];
		if (!child) throw new Error('Expected a Child injection');
		controls.push(each);

		expect(Object.keys(received ?? {}).sort()).toEqual(['kind', 'name', 'stop']);
		expect(received?.kind).toBe('component-child');
		expect(received?.name).toBe('badges#0');
		expect(received?.stop).toBe(child.stop);

		document.querySelector<HTMLButtonElement>('.badge button')?.click();
		expect(child.status).toBe('idle');
		expect(document.querySelector<HTMLElement>('.badge')?.childElementCount).toBe(0);
	});

	it('rejects unknown attached listener names and Child lookups', () => {
		expect(vueHooks.useAttachedListener).toBeTypeOf('function');
		document.body.innerHTML = '<section id="host"></section><section class="badge"></section>';
		const core = createMakoo();
		let componentError: unknown;
		let standaloneNameError: unknown;
		let childError: unknown;
		const Panel = defineComponent({
			setup() {
				try {
					vueHooks.useAttachedListener('missing');
				} catch (error) {
					componentError = error;
				}
				try {
					vueHooks.useAttachedListener('external');
				} catch (error) {
					standaloneNameError = error;
				}
				return () => h('p');
			}
		});
		const Badge = defineComponent({
			setup() {
				try {
					vueHooks.useAttachedListener('missing');
				} catch (error) {
					childError = error;
				}
				return () => h('span');
			}
		});
		core.apply([
			listen({
				name: 'external',
				listenAt: '#external',
				type: 'click',
				callback: () => {},
				timeout: 10_000
			}),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: vueAdapter,
				component: Panel
			}),
			injectEach({
				name: 'badges',
				injectAt: '.badge',
				adapter: vueAdapter,
				component: Badge
			})
		]);
		const component = core.injection('panel');
		const each = core.injection('badges');
		if (component.kind !== 'component') throw new Error('Expected a component injection');
		if (each.kind !== 'component-each') throw new Error('Expected a component-each injection');
		controls.push(component, each, core.listener('external'));

		expect(componentError).toMatchObject({
			code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
			details: { name: 'panel', listener: 'missing' }
		});
		expect(standaloneNameError).toMatchObject({
			code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
			details: { name: 'panel', listener: 'external' }
		});
		expect(childError).toMatchObject({
			code: 'MAKOO_ATTACHED_LISTENER_NOT_FOUND',
			details: { name: 'badges#0', listener: 'missing' }
		});
	});

	it('connects every attached listener before it is selected by name', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		const Panel = defineComponent({
			setup() {
				const play = vueHooks.useAttachedListener('play');
				const mute = vueHooks.useAttachedListener('mute');
				return () => h('p', `${play.status.value}/${mute.status.value}`);
			}
		});
		const core = createMakoo();
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: vueAdapter,
				component: Panel,
				listeners: ['play', 'mute'].map((name) =>
					listen({ name, listenAt: `#${name}`, type: 'click', callback: vi.fn() })
				)
			})
		]);
		controls.push(core.injection('panel'));
		await nextTick();
		expect(document.querySelector('#host')?.textContent).toBe('waiting/waiting');

		const mute = document.createElement('button');
		mute.id = 'mute';
		document.body.append(mute);
		await vi.waitFor(() =>
			expect(document.querySelector('#host')?.textContent).toBe('waiting/bound')
		);

		const play = document.createElement('button');
		play.id = 'play';
		document.body.append(play);
		await vi.waitFor(() =>
			expect(document.querySelector('#host')?.textContent).toBe('bound/bound')
		);
	});

	it('tracks a standalone listener error and reset while preserving the core commands', async () => {
		expect(vueHooks.useListener).toBeTypeOf('function');
		document.body.innerHTML = '<section id="host"></section>';
		vi.useFakeTimers();
		const core = createMakoo();
		type ListenerView = {
			kind: string;
			name: string;
			status: { value: string };
			lastError: { value: { code: string } | undefined };
			start: () => void;
			stop: () => void;
			remove: () => void;
		};
		let received: ListenerView | undefined;
		const states: Array<{ status: string; error: string | undefined }> = [];
		const Panel = defineComponent({
			setup() {
				const view = vueHooks.useListener('late') as ListenerView;
				received = view;
				watchEffect(
					() =>
						states.push({
							status: view.status.value,
							error: view.lastError.value?.code
						}),
					{ flush: 'sync' }
				);
				return () => h('p', 'component remains mounted');
			}
		});
		core.apply([
			listen({
				name: 'late',
				listenAt: '#late',
				type: 'click',
				callback: () => {},
				timeout: 10
			}),
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const listener = core.listener('late');
		const component = core.injection('panel');
		if (component.kind !== 'component') throw new Error('Expected a component injection');
		controls.push(component, listener);
		await vi.advanceTimersByTimeAsync(10);

		expect(received?.kind).toBe('listener');
		expect(received?.name).toBe('late');
		expect(Object.keys(received ?? {}).sort()).toEqual([
			'kind',
			'lastError',
			'name',
			'remove',
			'start',
			'status',
			'stop'
		]);
		expect(received?.status.value).toBe('failed');
		expect(received?.lastError.value?.code).toBe('MAKOO_TARGET_WAIT_TIMEOUT');
		expect(received?.start).toBe(listener.start);
		expect(received?.stop).toBe(listener.stop);
		expect(received?.remove).toBe(listener.remove);
		expect(states.at(-1)).toEqual({
			status: 'failed',
			error: 'MAKOO_TARGET_WAIT_TIMEOUT'
		});
		expect(document.querySelector('#host')?.textContent).toBe('component remains mounted');

		const late = document.createElement('button');
		late.id = 'late';
		document.body.append(late);
		received?.start();
		expect(received?.lastError.value).toBeUndefined();
		await vi.waitFor(() => expect(received?.status.value).toBe('bound'));
		expect(received?.lastError.value).toBeUndefined();
		expect(states.at(-1)).toEqual({ status: 'bound', error: undefined });
	});

	it('controls a standalone listener and leaves it running when the component stops', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		let received: ReturnType<typeof vueHooks.useListener> | undefined;
		const Panel = defineComponent({
			setup() {
				received = vueHooks.useListener('save');
				return () => h('p', received?.status.value);
			}
		});
		const core = createMakoo();
		core.apply([
			listen({ name: 'save', listenAt: '#save', type: 'click', callback: vi.fn() }),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: vueAdapter,
				component: Panel,
				listeners: [
					listen({ name: 'play', listenAt: '#play', type: 'click', callback: vi.fn() })
				]
			})
		]);
		controls.push(core.injection('panel'), core.listener('save'));
		await nextTick();
		const save = received;
		expect(document.querySelector('#host')?.textContent).toBe('waiting');

		save?.stop();
		await nextTick();
		expect(save?.status.value).toBe('idle');
		expect(core.listener('save').status).toBe('idle');
		save?.start();
		await nextTick();
		expect(core.listener('save').status).toBe('waiting');

		core.injection('panel').stop();
		expect(core.listener('save').status).toBe('waiting');
	});

	it.each([
		'panel',
		'play',
		'missing'
	])('does not resolve %s through the standalone listener hook', (name) => {
		document.body.innerHTML = '<section id="host"></section>';
		let missingError: unknown;
		const Panel = defineComponent({
			setup() {
				try {
					vueHooks.useListener(name);
				} catch (error) {
					missingError = error;
				}
				return () => h('p');
			}
		});
		const core = createMakoo();
		core.apply([
			listen({ name: 'save', listenAt: '#save', type: 'click', callback: vi.fn() }),
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: vueAdapter,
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
		controls.push(core.listener('save'), core.injection('panel'));
		expect(missingError).toMatchObject({ code: 'MAKOO_INJECTION_NOT_FOUND' });
	});

	it('stops updating refs after unmount and gives a restarted component fresh refs', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		const core = createMakoo();
		const attachedViews: Array<{ status: { value: string } }> = [];
		const standaloneViews: Array<{ status: { value: string } }> = [];
		const Panel = defineComponent({
			setup() {
				attachedViews.push(vueHooks.useAttachedListener('play'));
				standaloneViews.push(vueHooks.useListener('late'));
				return () => h('p', 'mounted');
			}
		});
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
				adapter: vueAdapter,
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
		controls.push(component, standalone);
		await vi.waitFor(() => expect(attachedViews[0]?.status.value).toBe('waiting'));
		expect(standaloneViews[0]?.status.value).toBe('waiting');

		component.stop();
		const late = document.createElement('button');
		late.id = 'late';
		document.body.append(late);
		await vi.waitFor(() => expect(standalone.status).toBe('bound'));
		expect(standaloneViews[0]?.status.value).toBe('waiting');

		const play = document.createElement('button');
		play.id = 'play';
		document.body.append(play);
		component.start();
		await vi.waitFor(() => expect(attachedViews.at(-1)?.status.value).toBe('bound'));
		expect(attachedViews[0]?.status.value).toBe('waiting');
	});
});

describe('Vue hook guards', () => {
	const cores: Array<ReturnType<typeof createMakoo>> = [];

	afterEach(() => {
		for (const core of cores.splice(0)) core.dispose();
		document.body.replaceChildren();
		VuePlugin.clear();
	});

	it('distinguishes missing context from missing effect scope', () => {
		expect(() => vueHooks.useInjection()).toThrow(
			expect.objectContaining({ code: 'MAKOO_VUE_HOOK_OUTSIDE_COMPONENT' })
		);
		expect(() => vueHooks.useAttachedListener('play')).toThrow(
			expect.objectContaining({ code: 'MAKOO_VUE_HOOK_OUTSIDE_COMPONENT' })
		);
		expect(() => vueHooks.useListener('late')).toThrow(
			expect.objectContaining({ code: 'MAKOO_VUE_HOOK_OUTSIDE_COMPONENT' })
		);

		document.body.innerHTML = '<section id="host"></section>';
		const core = createMakoo();
		cores.push(core);
		let commandView: CommandView | undefined;
		let attachedScopeError: unknown;
		let standaloneScopeError: unknown;
		VuePlugin.usePlugins({
			install(app) {
				app.runWithContext(() => {
					commandView = vueHooks.useInjection() as CommandView;
					try {
						vueHooks.useAttachedListener('play');
					} catch (error) {
						attachedScopeError = error;
					}
					try {
						vueHooks.useListener('late');
					} catch (error) {
						standaloneScopeError = error;
					}
				});
			}
		});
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
				adapter: vueAdapter,
				component: defineComponent({ render: () => h('p', 'mounted') }),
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
		if (component.kind !== 'component') throw new Error('Expected a component injection');

		expect(commandView?.kind).toBe('component');
		expect(attachedScopeError).toMatchObject({ code: 'MAKOO_VUE_HOOK_OUTSIDE_SCOPE' });
		expect(standaloneScopeError).toMatchObject({ code: 'MAKOO_VUE_HOOK_OUTSIDE_SCOPE' });
	});
});
