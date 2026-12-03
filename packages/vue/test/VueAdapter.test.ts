import {
	type ComponentInjection,
	createMakoo,
	inject,
	type ListenerInjection,
	type ListenerView,
	MakooError
} from '@makoojs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type App, defineComponent, h } from 'vue';
import { useAttachedListener } from '../src';
import { vueAdapter } from '../src/VueAdapter';
import { VuePlugin } from '../src/VuePlugin';

const listener = () => ({}) as ListenerInjection;

function createInjection(view: ListenerView): ComponentInjection {
	return {
		kind: 'component',
		name: 'panel',
		status: 'mounted',
		lastError: undefined,
		attachedListeners: { play: view },
		start: vi.fn(),
		stop: vi.fn(),
		remove: vi.fn(),
		subscribe: () => () => {}
	};
}

function createView(unsubscribe: () => void): ListenerView {
	return {
		status: 'waiting',
		lastError: undefined,
		subscribe: vi.fn(() => unsubscribe)
	};
}

const FailingChild = defineComponent({
	setup() {
		throw new Error('child setup failed');
	}
});

const SubscribingParent = defineComponent({
	setup() {
		const play = useAttachedListener('play');
		return () => h('div', [play.status.value, h(FailingChild)]);
	}
});

describe('VueAdapter', () => {
	afterEach(() => {
		document.body.innerHTML = '';
		vi.restoreAllMocks();
		VuePlugin.clear();
	});

	it('rethrows a mount failure when cleanup has nothing to report', () => {
		const cause = new TypeError('plugin install failed');
		VuePlugin.usePlugins({
			install() {
				throw cause;
			}
		});

		expect(() =>
			vueAdapter.mount({
				component: defineComponent({ render: () => h('div') }),
				props: undefined,
				container: document.createElement('div'),
				injection: createInjection(createView(() => {})),
				listener
			})
		).toThrow(cause);
	});

	it('releases state subscriptions created before a mount fails', () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const unsubscribe = vi.fn();
		const view = createView(unsubscribe);

		expect(() =>
			vueAdapter.mount({
				component: SubscribingParent,
				props: undefined,
				container: document.createElement('div'),
				injection: createInjection(view),
				listener
			})
		).toThrow(
			expect.objectContaining({
				code: 'MAKOO_MOUNT_CLEANUP_FAILED',
				cause: expect.objectContaining({ message: 'child setup failed' }),
				errors: [expect.objectContaining({ code: 'MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED' })]
			})
		);
		expect(view.subscribe).toHaveBeenCalledOnce();
		expect(unsubscribe).toHaveBeenCalledOnce();
	});

	it('reports subscription release failures after a failed mount', () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const releaseCause = new Error('release failed');

		let thrown: unknown;
		try {
			vueAdapter.mount({
				component: SubscribingParent,
				props: undefined,
				container: document.createElement('div'),
				injection: createInjection(
					createView(() => {
						throw releaseCause;
					})
				),
				listener
			});
		} catch (error) {
			thrown = error;
		}

		expect(thrown).toBeInstanceOf(MakooError);
		const aggregate = thrown as MakooError;
		expect(aggregate).toMatchObject({
			code: 'MAKOO_MOUNT_CLEANUP_FAILED',
			cause: expect.objectContaining({ message: 'child setup failed' })
		});
		expect(aggregate.errors).toHaveLength(2);
		expect(aggregate.errors).toEqual(
			expect.arrayContaining([
				releaseCause,
				expect.objectContaining({ code: 'MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED' })
			])
		);
	});

	it('rethrows an unmount failure unchanged', () => {
		const cause = new Error('unmount failed');
		const app = {
			unmount() {
				throw cause;
			}
		} as unknown as App;

		expect(() => vueAdapter.unmount(app)).toThrow(cause);
	});

	it('reports a throwing Vue unmount as cleanup failure through core', () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		document.body.innerHTML = '<section id="host"></section>';
		const cause = new Error('unmounted hook failed');
		const Panel = defineComponent({
			setup() {
				return () => h('p', 'panel');
			},
			unmounted() {
				throw cause;
			}
		});
		const core = createMakoo();
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		panel.stop();
		expect(panel.status).toBe('failed');
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED', cause })]
		});
		panel.start();
		expect(panel.status).toBe('waiting');
		panel.remove();
	});
});
