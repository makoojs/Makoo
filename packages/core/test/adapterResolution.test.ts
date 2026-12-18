import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MakooRuntime, MountAdapter } from '../src';
import { createMakoo, inject, injectEach, MakooError } from '../src';

const cores: MakooRuntime[] = [];

function makeCore(): MakooRuntime {
	const core = createMakoo();
	cores.push(core);
	return core;
}

function makeAdapter(
	mount: (params: Parameters<MountAdapter['mount']>[0]) => unknown = vi.fn(async () => 'mounted')
): MountAdapter {
	return {
		mount: async (params) => mount(params),
		unmount: vi.fn(async () => {})
	};
}

function tag<T extends object>(component: T, adapterTag: unknown): T {
	(component as Record<PropertyKey, unknown>)[Symbol.for('makoo.adapter')] = adapterTag;
	return component;
}

function resolvedTag(adapter: MountAdapter) {
	return {
		status: 'resolved' as const,
		framework: 'vue',
		file: 'src/Panel.vue',
		adapter
	};
}

beforeEach(() => {
	document.body.replaceChildren();
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
	for (const core of cores.splice(0)) core.dispose();
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

describe('component adapter resolution', () => {
	it('uses an explicit adapter without consulting a different resolved tag', () => {
		document.body.innerHTML = '<div id="host"></div>';
		const tagMount = vi.fn(() => 'tagged');
		const explicitMount = vi.fn(() => 'explicit');
		const component = tag(() => null, resolvedTag(makeAdapter(tagMount)));
		const core = makeCore();

		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: makeAdapter(explicitMount),
				component
			})
		]);

		expect(explicitMount).toHaveBeenCalledOnce();
		expect(tagMount).not.toHaveBeenCalled();
	});

	it('treats an explicit undefined adapter as omitted', () => {
		document.body.innerHTML = '<div id="host"></div>';
		const mount = vi.fn(() => 'tagged');
		const adapter = makeAdapter(mount);
		const component = tag(() => null, resolvedTag(adapter));
		const core = makeCore();

		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: undefined,
				component
			})
		]);

		expect(mount).toHaveBeenCalledOnce();
	});

	it('uses the resolved component tag when no adapter is supplied', () => {
		document.body.innerHTML = '<div id="host"></div>';
		const mount = vi.fn(() => 'tagged');
		const adapter = makeAdapter(mount);
		const component = tag(() => null, resolvedTag(adapter));
		const core = makeCore();

		core.apply([inject({ name: 'panel', injectAt: '#host', component })]);

		expect(mount).toHaveBeenCalledOnce();
	});

	it.each([
		['plain object', {}],
		['primitive', 'component'],
		['null', null]
	])('reports an untagged %s component', (_label, component) => {
		const declaration = () => inject({ name: 'panel', injectAt: '#host', component });

		expect(declaration).toThrow(MakooError);
		expect(declaration).toThrow(
			expect.objectContaining({
				code: 'MAKOO_ADAPTER_UNRESOLVED',
				category: 'configuration',
				details: { name: 'panel', status: 'untagged' },
				message:
					'Cannot determine the adapter for "panel": its component was not tagged by makoo(). Export it from a .vue/.svelte/.tsx/.jsx file, or set "adapter" explicitly.'
			})
		);
	});

	it.each([
		{
			label: 'ambiguous',
			tag: {
				status: 'ambiguous',
				frameworks: ['vue', 'react'],
				file: 'src/Mixed.tsx'
			},
			details: {
				name: 'panel',
				status: 'ambiguous',
				frameworks: ['vue', 'react'],
				file: 'src/Mixed.tsx'
			},
			message:
				'Cannot determine the adapter for "panel": "src/Mixed.tsx" imports both vue and react. Set "adapter" explicitly.'
		},
		{
			label: 'unsupported',
			tag: { status: 'unsupported', framework: 'solid', file: 'src/Panel.tsx' },
			details: {
				name: 'panel',
				status: 'unsupported',
				framework: 'solid',
				file: 'src/Panel.tsx'
			},
			message:
				'Cannot determine the adapter for "panel": "src/Panel.tsx" is a solid component and Makoo has no solid adapter. Set "adapter" to a solid adapter.'
		},
		{
			label: 'not-installed',
			tag: {
				status: 'not-installed',
				framework: 'vue',
				package: '@makoojs/vue',
				file: 'src/Panel.vue'
			},
			details: {
				name: 'panel',
				status: 'not-installed',
				framework: 'vue',
				package: '@makoojs/vue',
				file: 'src/Panel.vue'
			},
			message:
				'Cannot determine the adapter for "panel": "src/Panel.vue" is a vue component but @makoojs/vue is not installed. Install it or set "adapter" explicitly.'
		}
	])('preserves %s tag details in the error', ({ tag: componentTag, details, message }) => {
		const component = tag(() => null, componentTag);
		const declaration = () => inject({ name: 'panel', injectAt: '#host', component });

		expect(declaration).toThrow(MakooError);
		expect(declaration).toThrow(
			expect.objectContaining({
				code: 'MAKOO_ADAPTER_UNRESOLVED',
				category: 'configuration',
				details,
				message
			})
		);
	});
});

describe('Each Injection adapter resolution', () => {
	it('uses a resolved component tag for every Child Injection', () => {
		document.body.innerHTML = '<div class="badge"></div><div class="badge"></div>';
		const mount = vi.fn(() => 'badge');
		const component = tag(() => null, resolvedTag(makeAdapter(mount)));
		const core = makeCore();

		core.apply([injectEach({ name: 'badges', injectAt: '.badge', component })]);

		expect(mount).toHaveBeenCalledTimes(2);
	});

	it('throws synchronously when an Each Injection component is untagged', () => {
		expect(() => injectEach({ name: 'badges', injectAt: '.badge', component: {} })).toThrow(
			expect.objectContaining({
				code: 'MAKOO_ADAPTER_UNRESOLVED',
				category: 'configuration',
				details: { name: 'badges', status: 'untagged' }
			})
		);
	});
});
