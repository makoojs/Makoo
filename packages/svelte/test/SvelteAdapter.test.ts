import { type ComponentInjection, createMakoo, inject, type MakooError } from '@makoojs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { svelteAdapter } from '../src/SvelteAdapter';
import SvelteDestroyThrower from './components/SvelteDestroyThrower.svelte';
import SvelteFailingTree from './components/SvelteFailingTree.svelte';
import SvelteProps from './components/SvelteProps.svelte';
import SvelteThrower from './components/SvelteThrower.svelte';

const svelteInitFailureMessage = 'Svelte init failure';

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

	it('mounts into the provided container and unmounts', async () => {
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
		await svelteAdapter.unmount(handle);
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
		).toThrow(
			expect.objectContaining({ message: expect.stringContaining(svelteInitFailureMessage) })
		);

		expect(container.innerHTML).toBe('');
		expect(subscriptions).toBe(1);

		await Promise.resolve();
		expect(container.innerHTML).toBe('');
		expect(subscriptions).toBe(0);
	});

	it('reports an initialization failure through Core with the original cause', async () => {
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
		await vi.waitFor(() => expect(injection.status).toBe('failed'), { interval: 1 });
		expect(injection.lastError).toMatchObject({
			code: 'MAKOO_MOUNT_FAILED',
			cause: expect.objectContaining({
				message: expect.stringContaining(svelteInitFailureMessage)
			})
		});
		core.dispose();
	});

	it('reports an onDestroy failure through Core and locks its host', async () => {
		const cause = new Error('Svelte onDestroy failure');
		const core = createMakoo();
		const host = document.querySelector<HTMLElement>('#host');
		if (!host) throw new Error('Expected the host element');
		vi.spyOn(console, 'error').mockImplementation(() => {});
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SvelteDestroyThrower,
				props: { failure: cause }
			})
		]);

		const injection = core.injection('panel');
		injection.stop();
		expect(injection.status).toBe('stopping');
		await vi.waitFor(() => expect(injection.status).toBe('failed'), { interval: 1 });
		expect(injection.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED', cause })]
		});
		expect((injection.lastError?.errors?.[0] as MakooError | undefined)?.cause).toBe(cause);

		injection.start();
		await vi.waitFor(() => expect(injection.status).toBe('waiting'), { interval: 1 });
		expect(host.childElementCount).toBe(0);
		core.dispose();
	});

	it('settles a normal Core unmount and removes the container', async () => {
		const core = createMakoo();
		const host = document.querySelector<HTMLElement>('#host');
		if (!host) throw new Error('Expected the host element');
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SvelteProps,
				props: { title: 'hello' }
			})
		]);

		const injection = core.injection('panel');
		injection.stop();
		expect(injection.status).toBe('stopping');
		await vi.waitFor(() => expect(injection.status).toBe('idle'), { interval: 1 });
		expect(host.childElementCount).toBe(0);
		core.dispose();
	});
});
