import {
	type ComponentInjection,
	createMakoo,
	inject,
	type ListenerInjection
} from '@makoojs/core';
import { h } from 'preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preactAdapter } from '../src/PreactAdapter';

const preactMock = vi.hoisted(() => ({
	render: vi.fn(),
	actualRender: undefined as unknown as typeof import('preact').render
}));

vi.mock('preact', async (importOriginal) => {
	const actual = await importOriginal<typeof import('preact')>();
	preactMock.actualRender = actual.render;
	preactMock.render.mockImplementation(actual.render);
	return { ...actual, render: preactMock.render };
});

function Badge() {
	return h('span', null, 'Badge');
}

describe('PreactAdapter', () => {
	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
		preactMock.render.mockReset();
		preactMock.render.mockImplementation(preactMock.actualRender);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		preactMock.render.mockReset();
	});

	function badgeOf(core: ReturnType<typeof createMakoo>): ComponentInjection {
		const found = core.injection('badge');
		if (found.kind !== 'component') throw new Error('Expected component');
		return found;
	}

	it('renders into the core container and unmounts that container on stop', () => {
		const core = createMakoo();
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: preactAdapter, component: Badge })
		]);
		const badge = badgeOf(core);
		const container = document.querySelector<HTMLElement>('#host > div');

		expect(container?.textContent).toBe('Badge');
		expect(badge.status).toBe('mounted');

		badge.stop();
		expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0);
	});

	it('cleans the container and rethrows a mount failure unchanged', () => {
		const container = document.createElement('div');
		const injection: ComponentInjection = {
			kind: 'component',
			name: 'badge',
			status: 'mounted',
			lastError: undefined,
			attachedListeners: {},
			start() {},
			stop() {},
			remove() {},
			subscribe: () => () => {}
		};
		preactMock.render(h('p', null, 'existing'), container);
		const cause = new Error('render failed');
		preactMock.render.mockImplementationOnce(() => {
			throw cause;
		});

		expect(() =>
			preactAdapter.mount({
				component: Badge,
				props: undefined,
				container,
				injection,
				listener: () => ({}) as ListenerInjection
			})
		).toThrow(cause);
		expect(container.childElementCount).toBe(0);
	});

	it('reports a cleanup failure when clearing after mount throws also fails', () => {
		const container = document.createElement('div');
		const injection: ComponentInjection = {
			kind: 'component',
			name: 'badge',
			status: 'mounted',
			lastError: undefined,
			attachedListeners: {},
			start() {},
			stop() {},
			remove() {},
			subscribe: () => () => {}
		};
		const cause = new Error('render failed');
		const unmountCause = new Error('cleanup failed');
		preactMock.render.mockImplementationOnce(() => {
			throw cause;
		});
		preactMock.render.mockImplementationOnce(() => {
			throw unmountCause;
		});

		expect(() =>
			preactAdapter.mount({
				component: Badge,
				props: undefined,
				container,
				injection,
				listener: () => ({}) as ListenerInjection
			})
		).toThrow(
			expect.objectContaining({
				code: 'MAKOO_MOUNT_CLEANUP_FAILED',
				details: { name: 'badge' },
				cause,
				errors: [unmountCause]
			})
		);
	});

	it('rethrows an unmount failure unchanged', () => {
		const cause = new Error('cleanup failed');
		const container = document.createElement('div');
		preactMock.render.mockImplementationOnce(() => {
			throw cause;
		});

		expect(() => preactAdapter.unmount(container)).toThrow(cause);
	});

	it('reports a render failure through Core with the original cause', () => {
		const cause = new Error('render failed');
		preactMock.render.mockImplementationOnce(() => {
			throw cause;
		});
		const core = createMakoo();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: preactAdapter, component: Badge })
		]);

		expect(badgeOf(core).status).toBe('failed');
		expect(badgeOf(core).lastError).toMatchObject({
			code: 'MAKOO_MOUNT_FAILED',
			cause
		});
	});

	it('reports a throwing container cleanup as a Core cleanup failure', () => {
		const core = createMakoo();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: preactAdapter, component: Badge })
		]);
		preactMock.render.mockImplementationOnce(() => {
			throw new Error('cleanup failed');
		});
		const badge = badgeOf(core);

		badge.stop();
		expect(badge.status).toBe('failed');
		expect(badge.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED' })]
		});
		badge.remove();
	});
});
