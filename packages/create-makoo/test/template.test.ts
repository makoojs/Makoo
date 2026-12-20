import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { frameworks, generateProject } from '../src/template';
import { recommendedMakooVersions } from '../src/template/makooVersion';
import type { DependencyMode, InitData, MakooFramework, Variant } from '../src/template/types';
import { cleanupTempProjects, trackProject, withCwd } from './utils/tempProject';

const frameworkNames = Object.keys(frameworks) as MakooFramework[];
const variants: Variant[] = ['ts', 'js'];
const modes: DependencyMode[] = ['npm', 'local'];
const cases = frameworkNames.flatMap((framework) =>
	variants.flatMap((variant) =>
		modes.map((dependencyMode) => ({ framework, variant, dependencyMode }))
	)
);

afterEach(cleanupTempProjects);

describe('generateProject', () => {
	it.each(cases)('generates a shared %s project', async ({
		framework,
		variant,
		dependencyMode
	}) => {
		const root = await trackProject({});
		const projectName = `demo-${framework.toLowerCase()}-${variant}-${dependencyMode}`;
		const data: InitData = {
			projectName,
			scriptName: projectName,
			version: '0.0.1',
			nameSpace: 'npm/makoo',
			userScriptMatch: 'https://www.google.com/, https://example.com/*',
			variant,
			framework,
			dependencyMode
		};

		await withCwd(root, async () => {
			generateProject(data);

			const projectRoot = path.join(root, projectName);
			const template = frameworks[framework];
			const generatedFiles = readdirSync(projectRoot, {
				recursive: true,
				encoding: 'utf8'
			})
				.filter((file) => statSync(path.join(projectRoot, file)).isFile())
				.sort();
			const expectedFiles = [
				'.gitignore',
				`assets/${template.logo}`,
				'assets/makoo-icon.png',
				'package.json',
				`src/main.${variant}`,
				...Object.keys(template.injectionFiles(data)).map((file) =>
					path.join('src', 'injections', 'hello-world', file)
				),
				`vite.config.${variant}`,
				...(variant === 'ts'
					? ['env.d.ts', 'tsconfig.app.json', 'tsconfig.json', 'tsconfig.node.json']
					: [])
			].sort();
			const packageJson = JSON.parse(
				readFileSync(path.join(projectRoot, 'package.json'), 'utf-8')
			) as {
				scripts: Record<string, string>;
				dependencies: Record<string, string>;
				devDependencies: Record<string, string>;
			};
			const viteConfig = readFileSync(
				path.join(projectRoot, `vite.config.${variant}`),
				'utf-8'
			);
			const frameworkVersionKey =
				framework.toLowerCase() as keyof typeof recommendedMakooVersions;

			expect(generatedFiles).toEqual(expectedFiles);
			expect(packageJson.scripts).toEqual({
				dev: 'makoo dev',
				build: variant === 'ts' ? `${template.typeCheck} && makoo build` : 'makoo build',
				preview: 'makoo preview'
			});
			expect(packageJson.dependencies).toHaveProperty('@makoojs/core');
			expect(packageJson.dependencies).toHaveProperty(`@makoojs/${frameworkVersionKey}`);
			expect(packageJson.devDependencies).toHaveProperty('@makoojs/cli');
			if (dependencyMode === 'npm') {
				expect(packageJson.dependencies['@makoojs/core']).toBe(
					recommendedMakooVersions.core
				);
				expect(packageJson.dependencies[`@makoojs/${frameworkVersionKey}`]).toBe(
					recommendedMakooVersions[frameworkVersionKey]
				);
				expect(packageJson.devDependencies['@makoojs/cli']).toBe(
					recommendedMakooVersions.cli
				);
			}

			for (const dependency of Object.keys(template.dependencies)) {
				expect(packageJson.dependencies).toHaveProperty(dependency);
			}
			for (const dependency of Object.keys(template.devDependencies)) {
				expect(packageJson.devDependencies).toHaveProperty(dependency);
			}
			for (const dependency of Object.keys(template.tsDevDependencies)) {
				if (variant === 'ts') {
					expect(packageJson.devDependencies).toHaveProperty(dependency);
				} else {
					expect(packageJson.devDependencies).not.toHaveProperty(dependency);
				}
			}

			expect(viteConfig).toContain(template.vitePlugin.import);
			expect(viteConfig).toContain(`${template.vitePlugin.call},`);
			expect(viteConfig).toContain('makoo({');
			expect(viteConfig).toContain("entry: './src/main.");
			expect(viteConfig).toContain(
				"match: ['https://www.google.com/', 'https://example.com/*']"
			);
			if (dependencyMode === 'local') {
				expect(viteConfig).toContain(
					`dedupe: [${template.dedupe.map((dependency) => `'${dependency}'`).join(', ')}]`
				);
			} else {
				expect(viteConfig).not.toContain('dedupe:');
			}

			const mainSource = readFileSync(path.join(projectRoot, `src/main.${variant}`), 'utf-8');
			expect(mainSource).toContain(
				`import App from './injections/hello-world/${template.appFile(variant)}';`
			);
			if (framework === 'Svelte') {
				expect(mainSource).toContain("import { svelteAdapter } from '@makoojs/svelte';");
				expect(mainSource).toContain('adapter: svelteAdapter,');
			} else {
				expect(mainSource).not.toContain('adapter');
			}
			for (const configFile of [
				'tsconfig.json',
				'tsconfig.app.json',
				'tsconfig.node.json',
				'env.d.ts'
			]) {
				expect(existsSync(path.join(projectRoot, configFile))).toBe(variant === 'ts');
			}
			expect(existsSync(path.join(projectRoot, 'assets', template.logo))).toBe(true);
			expect(existsSync(path.join(projectRoot, 'assets', 'makoo-icon.png'))).toBe(true);

			if (dependencyMode === 'local') {
				expect(packageJson.dependencies['@makoojs/core']).toContain('/packages/core');
				expect(packageJson.dependencies[`@makoojs/${frameworkVersionKey}`]).toContain(
					`/packages/${frameworkVersionKey}`
				);
				expect(packageJson.devDependencies['@makoojs/cli']).toContain('/packages/cli');
			}
		});
	});
});
