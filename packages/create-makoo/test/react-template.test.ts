import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { recommendedMakooVersions } from '../src/template/makooVersion';
import { generateReactTemplate } from '../src/template/react-template';
import type { InitData } from '../src/template/types';
import { cleanupTempProjects, trackProject, withCwd } from './utils/tempProject';

afterEach(cleanupTempProjects);

function createInitData(variant: 'ts' | 'js', dependencyMode: 'npm' | 'local' = 'npm'): InitData {
	return {
		projectName: 'demo-react-app',
		scriptName: 'demo-react-app',
		version: '0.0.1',
		nameSpace: 'npm/makoo',
		userScriptMatch: 'https://www.google.com/',
		variant,
		framework: 'React',
		dependencyMode
	};
}

function readPackageJson(pathname: string): {
	scripts: Record<string, string>;
	dependencies: Record<string, string>;
	devDependencies: Record<string, string>;
} {
	return JSON.parse(readFileSync(pathname, 'utf-8'));
}

describe('generateReactTemplate', () => {
	it('creates React TypeScript template files', async () => {
		const root = await trackProject({});

		await withCwd(root, async () => {
			generateReactTemplate(createInitData('ts'));

			const projectRoot = path.join(root, 'demo-react-app');
			const packageJsonPath = path.join(projectRoot, 'package.json');
			const tsconfigPath = path.join(projectRoot, 'tsconfig.json');
			const appTsconfigPath = path.join(projectRoot, 'tsconfig.app.json');
			const viteConfigPath = path.join(projectRoot, 'vite.config.ts');
			const reactAssetPath = path.join(projectRoot, 'assets', 'react.svg');
			const makooAssetPath = path.join(projectRoot, 'assets', 'makoo-icon.png');
			const mainPath = path.join(projectRoot, 'src', 'main.ts');
			const appPath = path.join(projectRoot, 'src', 'injections', 'hello-world', 'App.tsx');
			const stylePath = path.join(
				projectRoot,
				'src',
				'injections',
				'hello-world',
				'style.css'
			);

			expect(existsSync(packageJsonPath)).toBe(true);
			expect(existsSync(tsconfigPath)).toBe(true);
			expect(existsSync(appTsconfigPath)).toBe(true);
			expect(existsSync(reactAssetPath)).toBe(true);
			expect(existsSync(makooAssetPath)).toBe(true);
			expect(existsSync(stylePath)).toBe(true);

			const packageJson = readPackageJson(packageJsonPath);

			expect(packageJson.scripts).toEqual({
				dev: 'makoo dev',
				build: 'tsc -b && makoo build',
				preview: 'makoo preview'
			});
			expect(packageJson.dependencies).toHaveProperty('react');
			expect(packageJson.dependencies).toHaveProperty('react-dom');
			expect(packageJson.devDependencies).toHaveProperty('vite');
			expect(packageJson.devDependencies).toHaveProperty('@vitejs/plugin-react');
			expect(packageJson.dependencies['@makoojs/core']).toBe(recommendedMakooVersions.core);
			expect(packageJson.dependencies['@makoojs/react']).toBe(recommendedMakooVersions.react);
			expect(packageJson.devDependencies['@makoojs/cli']).toBe(recommendedMakooVersions.cli);
			expect(readFileSync(appTsconfigPath, 'utf-8')).toContain('"jsx": "react-jsx"');
			expect(readFileSync(viteConfigPath, 'utf-8')).not.toContain(
				"dedupe: ['react', 'react-dom']"
			);
			expect(readFileSync(viteConfigPath, 'utf-8')).toContain("entry: './src/main.ts'");
			expect(readFileSync(viteConfigPath, 'utf-8')).toContain(
				'// This match rule is only an example.'
			);
			expect(readFileSync(viteConfigPath, 'utf-8')).toContain(
				"match: ['https://www.google.com/']"
			);
			expect(readFileSync(appPath, 'utf-8')).toContain('../../../assets/react.svg');
			const mainSource = readFileSync(mainPath, 'utf-8');
			expect(mainSource).toContain('const core = createMakoo();');
			expect(mainSource).toContain("import { reactAdapter } from '@makoojs/react';");
			expect(mainSource).toContain('core.apply([');
			expect(mainSource).toContain("name: 'hello-world'");
			expect(mainSource).toContain("injectAt: 'body'");
			expect(mainSource).toContain('adapter: reactAdapter');
			expect(mainSource).toContain('component: App');
			expect(mainSource).not.toContain('.start(');
			expect(mainSource).not.toContain('id:');
			expect(mainSource).not.toContain('artifact:');
			expect(mainSource).not.toContain('import.meta.hot');
			expect(mainSource).not.toContain('destroyAll');
			expect(mainSource).not.toContain('adapters:');
			expect(existsSync(path.join(projectRoot, 'injections', 'manifest.ts'))).toBe(false);
			expect(readFileSync(appPath, 'utf-8')).toContain('count is {count}');
			expect(readFileSync(stylePath, 'utf-8')).toContain('.logo-react');
		});
	});

	it('creates React JavaScript template files without tsconfig', async () => {
		const root = await trackProject({});

		await withCwd(root, async () => {
			generateReactTemplate(createInitData('js'));

			const projectRoot = path.join(root, 'demo-react-app');
			const packageJson = readPackageJson(path.join(projectRoot, 'package.json'));
			const mainSource = readFileSync(path.join(projectRoot, 'src', 'main.js'), 'utf-8');
			expect(existsSync(path.join(projectRoot, 'tsconfig.json'))).toBe(false);
			expect(existsSync(path.join(projectRoot, 'tsconfig.app.json'))).toBe(false);
			expect(existsSync(path.join(projectRoot, 'assets', 'react.svg'))).toBe(true);
			expect(existsSync(path.join(projectRoot, 'src', 'main.js'))).toBe(true);
			expect(
				existsSync(path.join(projectRoot, 'src', 'injections', 'hello-world', 'App.jsx'))
			).toBe(true);
			expect(existsSync(path.join(projectRoot, '.gitignore'))).toBe(true);
			expect(packageJson.scripts).toEqual({
				dev: 'makoo dev',
				build: 'makoo build',
				preview: 'makoo preview'
			});
			expect(mainSource).toContain('const core = createMakoo();');
			expect(mainSource).toContain("import { reactAdapter } from '@makoojs/react';");
			expect(mainSource).toContain('core.apply([');
			expect(mainSource).toContain("name: 'hello-world'");
			expect(mainSource).toContain("injectAt: 'body'");
			expect(mainSource).toContain('adapter: reactAdapter');
			expect(mainSource).toContain('component: App');
			expect(mainSource).not.toContain('.start(');
			expect(mainSource).not.toContain('id:');
			expect(mainSource).not.toContain('artifact:');
			expect(mainSource).not.toContain('import.meta.hot');
			expect(mainSource).not.toContain('destroyAll');
			expect(mainSource).not.toContain('adapters:');
		});
	});

	it('adds local resolve dedupe for React debug projects', async () => {
		const root = await trackProject({});

		await withCwd(root, async () => {
			generateReactTemplate(createInitData('ts', 'local'));

			const viteConfigPath = path.join(root, 'demo-react-app', 'vite.config.ts');
			const packageJsonPath = path.join(root, 'demo-react-app', 'package.json');

			expect(readFileSync(viteConfigPath, 'utf-8')).toContain(
				"dedupe: ['react', 'react-dom']"
			);
			expect(readFileSync(packageJsonPath, 'utf-8')).toContain('/packages/react');
			expect(readFileSync(packageJsonPath, 'utf-8')).toContain('/packages/core');
			expect(readFileSync(packageJsonPath, 'utf-8')).toContain('/packages/cli');
		});
	});
});
