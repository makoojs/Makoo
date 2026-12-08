// @vitest-environment node

import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { build as viteBuild } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adapterTag } from '../../src/vite/adapterTag';
import { cleanupTempProjects, trackProject } from '../utils/tempProject';

const adapterTagKey = Symbol.for('makoo.adapter');
const requireFromVue = createRequire(createRequire(import.meta.url).resolve('vue'));
const treeModuleSource = `
	export function TreeUsed() {
		return <span>USED_TREE_COMPONENT_MARKER</span>;
	}
	export function TreeUnused() {
		return <span>UNUSED_TREE_COMPONENT_MARKER</span>;
	}
`;
const vueReactivityPath = requireFromVue.resolve('@vue/reactivity');

type AdapterTag = {
	readonly status: string;
	readonly framework?: string;
	readonly file?: string;
	readonly frameworks?: readonly string[];
	readonly package?: string;
	readonly adapter?: unknown;
};

type BuiltModule = Record<string, unknown>;
type BuiltProject = { readonly exports: BuiltModule; readonly source: string };
type TestGlobal = typeof globalThis & {
	__makooVueAdapter?: unknown;
	__makooReactAdapter?: unknown;
};

async function buildProject(includeReactAdapter: boolean): Promise<BuiltProject> {
	const projectRoot = await trackProject({
		'package.json': JSON.stringify({ type: 'module' }),
		'src/main.ts': `
			import Panel from './Panel.vue';
			import Badge from './Badge.tsx';
			import Mixed from './Mixed.tsx';
			import Reactive from './Reactive.tsx';
			import { Plain } from './Plain.ts';
			import { defKeys } from './DefNs.ts';
			import Def from './Def.tsx';
			import { Same } from './Re.tsx';
			import { TreeUsed } from './TreeModule.tsx';
			export { Panel, Badge, Mixed, Reactive, Plain, Def, Same, TreeUsed, defKeys };
		`,
		'src/Panel.vue': `
			<script setup lang="ts">
			const label = 'panel';
			</script>
			<template><section>{{ label }}</section></template>
		`,
		'src/Badge.tsx': `
			export default function Badge() {
				return <span>badge</span>;
			}
		`,
		'src/Mixed.tsx': `
			import { ref } from 'vue';
			export default function Mixed() {
				const value = ref(1);
				return <span>{value.value}</span>;
			}
		`,
		'src/Reactive.tsx': `
			import { reactive } from '@vue/reactivity';
			export default function Reactive() {
				const value = reactive({ count: 1 });
				return <span>{value.count}</span>;
			}
		`,
		'src/Plain.ts': `
			export const Plain = { kind: 'plain' };
		`,
		'src/Def.tsx': `
			export default () => <i />;
		`,
		'src/DefNs.ts': `
			import * as ns from './Def.tsx';
			export const defKeys = Object.keys(ns);
		`,
		'src/Re.tsx': `
			import Panel from './Panel.vue';
			export const Same = Panel;
		`,
		'src/TreeModule.tsx': treeModuleSource,
		'src/stubs/vueAdapter.ts': `
			export const vueAdapter = { marker: 'vue-adapter-stub' };
			globalThis.__makooVueAdapter = vueAdapter;
		`,
		...(includeReactAdapter
			? {
					'src/stubs/reactAdapter.ts': `
						export const reactAdapter = { marker: 'react-adapter-stub' };
						globalThis.__makooReactAdapter = reactAdapter;
					`
				}
			: {})
	});
	const aliases = [
		{
			find: '@makoojs/vue',
			replacement: path.join(projectRoot, 'src/stubs/vueAdapter.ts')
		},
		{
			find: '@vue/reactivity',
			replacement: vueReactivityPath
		}
	];
	if (includeReactAdapter) {
		aliases.push({
			find: '@makoojs/react',
			replacement: path.join(projectRoot, 'src/stubs/reactAdapter.ts')
		});
	}

	await viteBuild({
		root: projectRoot,
		configFile: false,
		logLevel: 'silent',
		plugins: [vue(), adapterTag()],
		resolve: { alias: aliases },
		oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
		build: {
			write: true,
			outDir: path.join(projectRoot, 'dist'),
			emptyOutDir: true,
			lib: {
				entry: path.join(projectRoot, 'src/main.ts'),
				formats: ['es'],
				fileName: 'adapter-tag.js'
			}
		}
	});

	const outputDirectory = path.join(projectRoot, 'dist');
	const outputFile = (await readdir(outputDirectory)).find(
		(file) => file.endsWith('.js') || file.endsWith('.mjs')
	);
	if (!outputFile) throw new Error(`No JavaScript build output in ${outputDirectory}`);
	const outputPath = path.join(outputDirectory, outputFile);
	const source = await readFile(outputPath, 'utf8');
	const exports = (await import(pathToFileURL(outputPath).href)) as BuiltModule;
	return { exports, source };
}

function getAdapterTag(module: BuiltModule, name: string): AdapterTag | undefined {
	return (module[name] as { [adapterTagKey]?: AdapterTag } | null | undefined)?.[adapterTagKey];
}

function requireBuild(build: BuiltProject | undefined): BuiltProject {
	if (build === undefined) {
		throw new Error('Build result was not initialized');
	}
	return build;
}

afterAll(async () => {
	await cleanupTempProjects();
	delete (globalThis as TestGlobal).__makooVueAdapter;
	delete (globalThis as TestGlobal).__makooReactAdapter;
});

describe('adapter tag build integration', () => {
	let built: BuiltProject | undefined;
	let notInstalledBuild: BuiltProject | undefined;
	let vueAdapter: unknown;
	let reactAdapter: unknown;

	beforeAll(async () => {
		built = await buildProject(true);
		vueAdapter = (globalThis as TestGlobal).__makooVueAdapter;
		reactAdapter = (globalThis as TestGlobal).__makooReactAdapter;
		notInstalledBuild = await buildProject(false);
	}, 120_000);

	it('tags a Vue SFC default export with the Vue adapter', () => {
		const result = requireBuild(built);
		const panel = getAdapterTag(result.exports, 'Panel');
		expect(panel).toMatchObject({
			status: 'resolved',
			framework: 'vue',
			file: 'src/Panel.vue'
		});
		expect(panel?.adapter).toBe(vueAdapter);
	});

	it('tags a TSX default export with the React adapter', () => {
		const result = requireBuild(built);
		const badge = getAdapterTag(result.exports, 'Badge');
		expect(badge).toMatchObject({
			status: 'resolved',
			framework: 'react',
			file: 'src/Badge.tsx'
		});
		expect(badge?.adapter).toBe(reactAdapter);
	});

	it('marks a Vue and React module ambiguous', () => {
		const result = requireBuild(built);
		expect(getAdapterTag(result.exports, 'Mixed')).toMatchObject({
			status: 'ambiguous',
			frameworks: ['react', 'vue'],
			file: 'src/Mixed.tsx'
		});
	});

	it('keeps a module importing @vue/reactivity tagged as React', () => {
		const result = requireBuild(built);
		expect(getAdapterTag(result.exports, 'Reactive')).toMatchObject({
			status: 'resolved',
			framework: 'react',
			file: 'src/Reactive.tsx'
		});
	});

	it('leaves a plain TypeScript module untagged', () => {
		const result = requireBuild(built);
		expect(getAdapterTag(result.exports, 'Plain')).toBeUndefined();
	});

	it('tags an anonymous default and exposes only the default namespace key', () => {
		const result = requireBuild(built);
		expect(getAdapterTag(result.exports, 'Def')).toMatchObject({
			status: 'resolved',
			framework: 'react',
			file: 'src/Def.tsx'
		});
		expect(result.exports.defKeys).toEqual(['default']);
	});

	it('preserves the Vue tag when an imported value is re-exported', () => {
		const result = requireBuild(built);
		expect(getAdapterTag(result.exports, 'Same')).toMatchObject({
			status: 'resolved',
			framework: 'vue',
			file: 'src/Panel.vue'
		});
		expect(getAdapterTag(result.exports, 'Same')?.adapter).toBe(vueAdapter);
	});

	it('reports a missing adapter package and omits its adapter stub', () => {
		const result = requireBuild(notInstalledBuild);
		expect(getAdapterTag(result.exports, 'Badge')).toMatchObject({
			status: 'not-installed',
			framework: 'react',
			package: '@makoojs/react',
			file: 'src/Badge.tsx'
		});
		expect(result.source).not.toContain('react-adapter-stub');
	});

	it('tree-shakes an unused component while keeping the used component tag', () => {
		const result = requireBuild(built);
		const treeUsed = getAdapterTag(result.exports, 'TreeUsed');

		expect(result.source).toContain('USED_TREE_COMPONENT_MARKER');
		expect(result.source).not.toContain('UNUSED_TREE_COMPONENT_MARKER');
		expect(treeUsed).toMatchObject({
			status: 'resolved',
			framework: 'react',
			file: 'src/TreeModule.tsx'
		});
		expect(treeUsed?.adapter).toBe(reactAdapter);
	});
});
