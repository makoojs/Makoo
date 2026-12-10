import { describe, expect, it } from 'vitest';
import { classify } from '../../../src/vite/adapterTag/frameworks';

describe('classify', () => {
	const installed = async () => true;

	it.each([
		['react', 'react'],
		['react/jsx-runtime', 'react'],
		['react/jsx-dev-runtime', 'react'],
		['react-dom', 'react'],
		['react-dom/client', 'react'],
		['preact', 'preact'],
		['preact/jsx-runtime', 'preact'],
		['preact/jsx-dev-runtime', 'preact'],
		['preact/compat', 'preact'],
		['vue', 'vue'],
		['@vue/runtime-dom', 'vue'],
		['@vue/runtime-core', 'vue'],
		['/p/src/Ext.html?vue&type=template&src=true&lang.js', 'vue'],
		['solid-js/web', 'solid'],
		['solid-js/h', 'solid'],
		['solid-js/html', 'solid'],
		['svelte/internal/client', 'svelte']
	] as const)('recognizes the %s render import', async (specifier, framework) => {
		expect(await classify([specifier], installed)).toMatchObject({ framework });
	});

	it.each([
		'preact/hooks',
		'@preact/signals',
		'@vue/reactivity',
		'@vue/shared',
		'/p/src/shims/vue.ts',
		'/p/src/react-utils.ts',
		'/p/src/Panel.vue?vue&type=style&index=0&lang.css',
		'solid-js',
		'solid-js/store',
		'svelte/store',
		'svelte/internal',
		'svelte/internal/disclose-version',
		'react/compiler-runtime',
		'element-plus'
	])('ignores the non-render import %s', async (specifier) => {
		expect(await classify([specifier], installed)).toBeUndefined();
	});

	it('reports every rendering framework when there is more than one', async () => {
		expect(await classify(['solid-js/web', 'vue', 'react/jsx-runtime'], installed)).toEqual({
			status: 'ambiguous',
			frameworks: ['react', 'vue', 'solid']
		});
	});

	it('reports a framework without a Makoo adapter as unsupported', async () => {
		expect(await classify(['solid-js/web'], installed)).toEqual({
			status: 'unsupported',
			framework: 'solid'
		});
	});

	it('reports a missing adapter package as not installed', async () => {
		expect(await classify(['vue'], async () => false)).toEqual({
			status: 'not-installed',
			framework: 'vue',
			package: '@makoojs/vue'
		});
	});

	it('names adapter exports for installed adapters', async () => {
		expect(await classify(['react-dom/client'], installed)).toEqual({
			status: 'resolved',
			framework: 'react',
			adapter: { package: '@makoojs/react', name: 'reactAdapter' }
		});
		expect(await classify(['preact/jsx-runtime'], installed)).toEqual({
			status: 'resolved',
			framework: 'preact',
			adapter: { package: '@makoojs/preact', name: 'preactAdapter' }
		});
		expect(await classify(['svelte/internal/client'], installed)).toEqual({
			status: 'resolved',
			framework: 'svelte',
			adapter: { package: '@makoojs/svelte', name: 'svelteAdapter' }
		});
	});
});
