import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateProject } from '../../src/template';
import type { InitData } from '../../src/template/types';
import { cleanupTempProjects, trackProject, withCwd } from '../utils/tempProject';

afterEach(cleanupTempProjects);

describe('Preact template', () => {
	it('uses Preact JSX settings and class attributes', async () => {
		const root = await trackProject({});
		const data: InitData = {
			projectName: 'preact-project',
			scriptName: 'preact-project',
			version: '0.0.1',
			nameSpace: 'npm/makoo',
			userScriptMatch: 'https://www.google.com/',
			variant: 'ts',
			framework: 'Preact',
			dependencyMode: 'npm'
		};

		await withCwd(root, async () => {
			generateProject(data);

			const projectRoot = path.join(root, data.projectName);
			const appTsconfig = readFileSync(path.join(projectRoot, 'tsconfig.app.json'), 'utf-8');
			const appSource = readFileSync(
				path.join(projectRoot, 'src/injections/hello-world/App.tsx'),
				'utf-8'
			);

			expect(appTsconfig).toContain('"jsxImportSource": "preact"');
			expect(appSource).toContain('class="makoo-hello-world"');
		});
	});
});
