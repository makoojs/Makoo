import {
	type ComponentInjection,
	createMakoo,
	inject,
	listen,
	type MakooError
} from '@makoojs/core';
import { reactAdapter, useAttachedListener, useInjection } from '@makoojs/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import {
	useAttachedListener as useVueAttachedListener,
	useInjection as useVueInjection,
	vueAdapter
} from '../src';

function element(selector: string): HTMLElement {
	const target = document.querySelector<HTMLElement>(selector);
	if (!target) throw new Error(`Missing test element: ${selector}`);
	return target;
}

function componentOf(core: ReturnType<typeof createMakoo>, name: string): ComponentInjection {
	const injection = core.injection(name);
	if (injection.kind !== 'component') throw new Error('Expected a component');
	return injection;
}

function listenerStatus(
	core: ReturnType<typeof createMakoo>,
	name: string
): { getSnapshot(): string; readonly lastError: MakooError | undefined } {
	const listener = core.listener(name);
	return {
		getSnapshot: () => listener.status,
		get lastError() {
			return listener.lastError;
		}
	};
}

const VuePanel = defineComponent({
	setup() {
		const panel = useVueInjection();
		const play = useVueAttachedListener('play');
		return () => h('p', { class: 'vue-panel' }, `${panel.name}:${play.status.value}`);
	}
});

function ReactPanel() {
	const panel = useInjection();
	const play = useAttachedListener('play');
	return createElement('p', { className: 'react-panel' }, `${panel.name}:${play.status}`);
}

describe('mixed Vue, React, and listener runtime', () => {
	beforeEach(() => {
		document.body.innerHTML =
			'<section id="vue-host"></section><section id="react-host"></section><button id="vue-play"></button><button id="react-play"></button><button id="standalone"></button>';
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.restoreAllMocks();
		document.body.replaceChildren();
	});

	it('rejects a mixed batch before starting when a top-level name or attached name conflicts', () => {
		const core = createMakoo();
		expect(() =>
			core.apply([
				inject({
					name: 'shared',
					injectAt: '#vue-host',
					adapter: vueAdapter,
					component: VuePanel
				}),
				listen({
					name: 'shared',
					listenAt: '#standalone',
					type: 'click',
					callback: vi.fn()
				})
			])
		).toThrow(expect.objectContaining({ code: 'MAKOO_INJECTION_NAME_CONFLICT' }));
		expect(element('#vue-host').childElementCount).toBe(0);

		expect(() =>
			core.apply([
				inject({
					name: 'vue-panel',
					injectAt: '#vue-host',
					adapter: vueAdapter,
					component: VuePanel,
					listeners: [
						listen({
							name: 'play',
							listenAt: '#vue-play',
							type: 'click',
							callback: vi.fn()
						}),
						listen({
							name: 'play',
							listenAt: '#react-play',
							type: 'click',
							callback: vi.fn()
						})
					]
				})
			])
		).toThrow(expect.objectContaining({ code: 'MAKOO_INJECTION_NAME_CONFLICT' }));
		expect(element('#vue-host').childElementCount).toBe(0);
	});

	it('runs mixed frameworks, stops Vue separately, then disposes the rest', async () => {
		const standalone = vi.fn();
		const core = createMakoo();
		core.apply([
			inject({
				name: 'vue-panel',
				injectAt: '#vue-host',
				adapter: vueAdapter,
				component: VuePanel,
				reinject: true,
				listeners: [
					listen({
						name: 'play',
						listenAt: '#vue-play',
						type: 'click',
						callback: vi.fn()
					})
				]
			}),
			inject({
				name: 'react-panel',
				injectAt: '#react-host',
				adapter: reactAdapter,
				component: ReactPanel,
				reinject: true,
				listeners: [
					listen({
						name: 'play',
						listenAt: '#react-play',
						type: 'click',
						callback: vi.fn()
					})
				]
			}),
			listen({
				name: 'standalone',
				listenAt: '#standalone',
				type: 'click',
				callback: standalone
			})
		]);
		await nextTick();

		await vi.waitFor(() => expect(element('#vue-host').textContent).toBe('vue-panel:bound'));
		await vi.waitFor(() =>
			expect(element('#react-host').textContent).toBe('react-panel:bound')
		);
		expect(Object.keys(componentOf(core, 'vue-panel').attachedListeners)).toEqual(['play']);
		element('#standalone').click();
		expect(standalone).toHaveBeenCalledOnce();
		expect(listenerStatus(core, 'standalone').getSnapshot()).toBe('bound');
		expect(listenerStatus(core, 'standalone').lastError).toBeUndefined();

		element('#vue-play').remove();
		await vi.waitFor(() =>
			expect(componentOf(core, 'vue-panel').attachedListeners.play?.status).toBe('waiting')
		);
		await vi.waitFor(() => expect(componentOf(core, 'vue-panel').status).toBe('mounted'), {
			interval: 1
		});
		expect(componentOf(core, 'vue-panel').status).toBe('mounted');
		expect(element('#react-host').textContent).toBe('react-panel:bound');
		const vuePlay = document.createElement('button');
		vuePlay.id = 'vue-play';
		document.body.append(vuePlay);
		await vi.waitFor(() => expect(element('#vue-host').textContent).toBe('vue-panel:bound'));

		const reactHost = element('#react-host');
		const nextReactHost = document.createElement('section');
		nextReactHost.id = 'react-host';
		reactHost.replaceWith(nextReactHost);
		await vi.waitFor(() => expect(nextReactHost.textContent).toBe('react-panel:bound'), {
			interval: 1
		});
		await vi.waitFor(
			() =>
				expect([
					componentOf(core, 'react-panel').status,
					componentOf(core, 'vue-panel').status
				]).toEqual(['mounted', 'mounted']),
			{ interval: 1 }
		);
		expect(componentOf(core, 'react-panel').status).toBe('mounted');
		expect(componentOf(core, 'vue-panel').status).toBe('mounted');

		componentOf(core, 'vue-panel').stop();
		await vi.waitFor(() => expect(element('#vue-host').childElementCount).toBe(0), {
			interval: 1
		});
		expect(element('#react-host').textContent).toBe('react-panel:bound');
		element('#standalone').click();
		expect(standalone).toHaveBeenCalledTimes(2);

		core.dispose();
		await vi.waitFor(
			() => expect(document.body.querySelector('#vue-host p, #react-host p')).toBeNull(),
			{ interval: 1 }
		);
		element('#standalone').click();
		expect(standalone).toHaveBeenCalledTimes(2);
		expect(() => core.listener('standalone')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
		);
		expect(() => core.injection('react-panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
		);
	});
});
