import { preactTemplate } from './frameworks/preact';
import { reactTemplate } from './frameworks/react';
import { svelteTemplate } from './frameworks/svelte';
import { vueTemplate } from './frameworks/vue';
import { generateProjectFiles } from './project';
import type { FrameworkTemplate, InitData, MakooFramework } from './types';

export const frameworks: Record<MakooFramework, FrameworkTemplate> = {
	Vue: vueTemplate,
	React: reactTemplate,
	Preact: preactTemplate,
	Svelte: svelteTemplate
};

export function generateProject(data: InitData): void {
	generateProjectFiles(data, frameworks[data.framework]);
}
