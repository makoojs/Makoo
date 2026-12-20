import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { generateProject } from '../../src/template';
import type { InitData } from '../../src/template/types';
import { cleanupTempProjects, trackProject, withCwd } from '../utils/tempProject';

afterEach(cleanupTempProjects);

describe('React template', () => {
	it('uses umd-react globals and the React TypeScript JSX setting', async () => {
		const root = await trackProject({});
		const data: InitData = {
			projectName: 'react-project',
			scriptName: 'react-project',
			version: '0.0.1',
			nameSpace: 'npm/makoo',
			userScriptMatch: 'https://www.google.com/',
			variant: 'ts',
			framework: 'React',
			dependencyMode: 'npm'
		};

		await withCwd(root, async () => {
			generateProject(data);

			const projectRoot = path.join(root, data.projectName);
			const viteConfig = readFileSync(path.join(projectRoot, 'vite.config.ts'), 'utf-8');
			const appTsconfig = readFileSync(path.join(projectRoot, 'tsconfig.app.json'), 'utf-8');

			expect(viteConfig).toContain('umd-react/dist/react.production.min.js');
			expect(viteConfig).toContain('externalGlobals');
			expect(appTsconfig).toContain('"jsx": "react-jsx"');
		});
	});
});
