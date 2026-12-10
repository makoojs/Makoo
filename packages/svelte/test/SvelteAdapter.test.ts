import { type ComponentInjection, createMakoo, inject } from '@makoojs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { svelteAdapter } from '../src/SvelteAdapter';
import SvelteFailingTree from './components/SvelteFailingTree.svelte';
import SvelteProps from './components/SvelteProps.svelte';
import SvelteThrower from './components/SvelteThrower.svelte';

const svelteInitFailureMessage = 'Svelte init failure\n\n\tin <unknown>\n';

function componentInjection(
	attachedListeners: ComponentInjection['attachedListeners'] = {}
): ComponentInjection {
	return {
		kind: 'component',
		name: 'panel',
		status: 'mounted',
		lastError: undefined,
		attachedListeners,
		start() {},
		stop() {},
		remove() {},
		subscribe: () => () => {}
	};
}

describe('SvelteAdapter', () => {
	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
	});

	afterEach(() => {
		vi.restoreAllMocks();
		document.body.replaceChildren();
	});

	it('mounts into the provided container and unmounts synchronously', () => {
		const container = document.createElement('div');
		const handle = svelteAdapter.mount({
			component: SvelteProps,
			props: { title: 'hello' },
			container,
			injection: componentInjection(),
			listener: () => {
				throw new Error('unexpected listener lookup');
			}
		});

		expect(container.textContent).toBe('hello');
		svelteAdapter.unmount(handle);
		expect(container.innerHTML).toBe('');
	});

	it('rethrows an initialization failure after Svelte clears partial DOM and subscriptions', async () => {
		const container = document.createElement('div');
		let subscriptions = 0;
		const injection = componentInjection({
			play: {
				status: 'waiting',
				lastError: undefined,
				subscribe: () => {
					subscriptions += 1;
					return () => {
						subscriptions -= 1;
					};
				}
			}
		});

		expect(() =>
			svelteAdapter.mount({
				component: SvelteFailingTree,
				props: undefined,
				container,
				injection,
				listener: () => {
					throw new Error('unexpected listener lookup');
				}
			})
		).toThrow(expect.objectContaining({ message: svelteInitFailureMessage }));

		expect(container.innerHTML).toBe('');
		expect(subscriptions).toBe(1);

		await Promise.resolve();
		expect(container.innerHTML).toBe('');
		expect(subscriptions).toBe(0);
	});

	it('reports an initialization failure through Core with the original cause', () => {
		const core = createMakoo();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SvelteThrower
			})
		]);

		const injection = core.injection('panel');
		expect(injection.status).toBe('failed');
		expect(injection.lastError).toMatchObject({
			code: 'MAKOO_MOUNT_FAILED',
			cause: expect.objectContaining({ message: svelteInitFailureMessage })
		});
		core.dispose();
	});
});
