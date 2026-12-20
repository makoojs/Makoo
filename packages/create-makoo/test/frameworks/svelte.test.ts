import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateProject } from '../../src/template';
import type { InitData } from '../../src/template/types';
import { cleanupTempProjects, trackProject, withCwd } from '../utils/tempProject';

afterEach(cleanupTempProjects);

describe('Svelte template', () => {
	it('uses Svelte runes and omits a Svelte config and external globals', async () => {
		const root = await trackProject({});
		const data: InitData = {
			projectName: 'svelte-project',
			scriptName: 'svelte-project',
			version: '0.0.1',
			nameSpace: 'npm/makoo',
			userScriptMatch: 'https://www.google.com/',
			variant: 'ts',
			framework: 'Svelte',
			dependencyMode: 'npm'
		};

		await withCwd(root, async () => {
			generateProject(data);

			const projectRoot = path.join(root, data.projectName);
			const viteConfig = readFileSync(path.join(projectRoot, 'vite.config.ts'), 'utf-8');
			const appTsconfig = readFileSync(path.join(projectRoot, 'tsconfig.app.json'), 'utf-8');
			const appSource = readFileSync(
				path.join(projectRoot, 'src/injections/hello-world/App.svelte'),
				'utf-8'
			);

			const mainSource = readFileSync(path.join(projectRoot, 'src/main.ts'), 'utf-8');

			expect(mainSource).toContain("import { svelteAdapter } from '@makoojs/svelte';");
			expect(mainSource).toContain('adapter: svelteAdapter,');
			expect(appSource).toContain('let count = $state(0);');
			expect(appSource).toContain('onclick={() => count += 1}');
			expect(appTsconfig).toContain('"svelte"');
			expect(existsSync(path.join(projectRoot, 'svelte.config.js'))).toBe(false);
			expect(viteConfig).not.toContain('externalGlobals');
		});
	});
});
