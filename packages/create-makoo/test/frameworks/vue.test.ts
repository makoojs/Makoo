import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateProject } from '../../src/template';
import type { InitData } from '../../src/template/types';
import { cleanupTempProjects, trackProject, withCwd } from '../utils/tempProject';

afterEach(cleanupTempProjects);

describe('Vue template', () => {
	it('uses the Vue CDN global and scoped component styles', async () => {
		const root = await trackProject({});
		const data: InitData = {
			projectName: 'vue-project',
			scriptName: 'vue-project',
			version: '0.0.1',
			nameSpace: 'npm/makoo',
			userScriptMatch: 'https://www.google.com/',
			variant: 'ts',
			framework: 'Vue',
			dependencyMode: 'npm'
		};

		await withCwd(root, async () => {
			generateProject(data);

			const projectRoot = path.join(root, data.projectName);
			const viteConfig = readFileSync(path.join(projectRoot, 'vite.config.ts'), 'utf-8');
			const appSource = readFileSync(
				path.join(projectRoot, 'src/injections/hello-world/App.vue'),
				'utf-8'
			);

			expect(viteConfig).toContain("cdn.jsdelivr('Vue', 'dist/vue.global.min.js')");
			expect(appSource).toContain('<style scoped>');
		});
	});
});
