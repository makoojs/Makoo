import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { resolveAssetRoot, resolveLocalPackagePath } from '../paths';
import { recommendedMakooVersions } from './makooVersion';
import type {
	DependencyMode,
	FrameworkTemplate,
	InitData,
	MakooDependencyResult,
	MakooFramework
} from './types';

const gitignoreTemplate = `# Logs
logs
*.log
npm-debug.log*
yarn-debug.log*
yarn-error.log*
pnpm-debug.log*
lerna-debug.log*

node_modules
dist
dist-ssr
*.local

# Editor directories and files
.vscode/*
!.vscode/extensions.json
.idea
.DS_Store
*.suo
*.ntvs*
*.njsproj
*.sln
*.sw?
`;

export function resolveDependencyMode(debug = process.env.MAKOO_DEBUG_LOCAL_DEPS): DependencyMode {
	return debug === '1' || debug === 'true' ? 'local' : 'npm';
}

export function resolveMakooDependencies(
	framework: MakooFramework,
	mode: DependencyMode
): MakooDependencyResult {
	const packagePath = (name: string): string =>
		mode === 'local'
			? resolveLocalPackagePath(name)
			: recommendedMakooVersions[name as keyof typeof recommendedMakooVersions];
	const frameworkPackage = framework.toLowerCase();

	return {
		dependencies: {
			'@makoojs/core': packagePath('core'),
			[`@makoojs/${frameworkPackage}`]: packagePath(frameworkPackage)
		},
		devDependencies: {
			'@makoojs/cli': packagePath('cli')
		}
	};
}

function ensureDir(dir: string): void {
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function writeTemplateFiles(root: string, files: Record<string, string>): void {
	ensureDir(root);

	for (const [file, content] of Object.entries(files)) {
		const filePath = join(root, file);
		ensureDir(dirname(filePath));
		writeFileSync(filePath, content, 'utf-8');
	}
}

function copyTemplateAssets(root: string, logo: string): void {
	const assetRoot = resolveAssetRoot();
	ensureDir(join(root, 'assets'));

	for (const asset of [logo, 'makoo-icon.png']) {
		copyFileSync(join(assetRoot, asset), join(root, 'assets', asset));
	}
}

function writeGitignoreFile(root: string): void {
	writeTemplateFiles(root, {
		'.gitignore': gitignoreTemplate
	});
}

function toJson(value: unknown): string {
	return `${JSON.stringify(value, null, 2)}\n`;
}

function createTypeScriptConfigFiles(root: string, template: FrameworkTemplate): void {
	const appTypes = template.tsconfig.appTypes ?? ['vite/client'];

	writeTemplateFiles(root, {
		'tsconfig.json': toJson({
			files: [],
			references: [{ path: './tsconfig.app.json' }, { path: './tsconfig.node.json' }]
		}),
		'tsconfig.app.json': toJson({
			compilerOptions: {
				tsBuildInfoFile: './node_modules/.tmp/tsconfig.app.tsbuildinfo',
				target: 'ES2023',
				useDefineForClassFields: true,
				module: 'ESNext',
				lib: ['ES2023', 'DOM', 'DOM.Iterable'],
				types: appTypes,
				skipLibCheck: true,
				moduleResolution: 'bundler',
				allowImportingTsExtensions: true,
				isolatedModules: true,
				moduleDetection: 'force',
				noEmit: true,
				strict: true,
				noUnusedLocals: true,
				noUnusedParameters: true,
				noFallthroughCasesInSwitch: true,
				noUncheckedSideEffectImports: true,
				forceConsistentCasingInFileNames: true,
				...template.tsconfig.appCompilerOptions
			},
			include: template.tsconfig.appInclude
		}),
		'tsconfig.node.json': toJson({
			compilerOptions: {
				tsBuildInfoFile: './node_modules/.tmp/tsconfig.node.tsbuildinfo',
				target: 'ES2023',
				lib: ['ES2023'],
				types: ['node'],
				module: 'ESNext',
				skipLibCheck: true,
				moduleResolution: 'bundler',
				allowImportingTsExtensions: true,
				isolatedModules: true,
				moduleDetection: 'force',
				noEmit: true,
				strict: true,
				noUnusedLocals: true,
				noUnusedParameters: true,
				noFallthroughCasesInSwitch: true,
				noUncheckedSideEffectImports: true
			},
			include: ['vite.config.ts']
		}),
		'env.d.ts': '/// <reference types="vite/client" />\n'
	});
}

function packageJsonTemplate(data: InitData, template: FrameworkTemplate): string {
	const makooDependencies = resolveMakooDependencies(data.framework, data.dependencyMode);
	const obj = {
		name: data.projectName,
		version: data.version,
		type: 'module',
		scripts: {
			dev: 'makoo dev',
			build: data.variant === 'ts' ? `${template.typeCheck} && makoo build` : 'makoo build',
			preview: 'makoo preview'
		},
		dependencies: {
			...template.dependencies,
			...makooDependencies.dependencies
		},
		devDependencies: {
			...template.devDependencies,
			...(data.variant === 'ts' ? template.tsDevDependencies : {}),
			...makooDependencies.devDependencies
		}
	};

	return `${JSON.stringify(obj, null, 2)}\n`;
}

function viteConfigTemplate(data: InitData, template: FrameworkTemplate): string {
	const matches = data.userScriptMatch
		.split(',')
		.map((match) => `'${match.trim()}'`)
		.join(', ');
	const resolveBlock =
		data.dependencyMode === 'local'
			? `  resolve: {
    dedupe: [${template.dedupe.map((dependency) => `'${dependency}'`).join(', ')}]
  },
`
			: '';
	const cliImports = [...(template.externalGlobals?.cliImports ?? []), 'makoo'].join(', ');
	const externalGlobals = template.externalGlobals ? `${template.externalGlobals.code}\n` : '';

	return `import { defineConfig } from 'vite';
${template.vitePlugin.import}
import { ${cliImports} } from '@makoojs/cli';

export default defineConfig({
${resolveBlock}  plugins: [
    ${template.vitePlugin.call},
    makoo({
      entry: './src/main.${data.variant}',
      app: {
        name: '${data.scriptName}',
        version: '${data.version}'
      },
      monkey: {
        userscript: {
          icon: 'https://vitejs.dev/logo.svg',
          namespace: '${data.nameSpace}',
          // This match rule is only an example. Replace it with the pages your userscript supports.
          match: [${matches}],
        },
${externalGlobals}      },
    }),
  ],
});
`;
}

function mainTemplate(data: InitData, template: FrameworkTemplate): string {
	const adapterImport = template.adapter
		? `import { ${template.adapter} } from '@makoojs/${data.framework.toLowerCase()}';\n`
		: '';
	const adapterField = template.adapter ? `\n    adapter: ${template.adapter},` : '';

	return `import { createMakoo, inject } from '@makoojs/core';
${adapterImport}import App from './injections/hello-world/${template.appFile(data.variant)}';

const core = createMakoo();
core.apply([
  inject({
    name: 'hello-world',
    injectAt: 'body',
    component: App,${adapterField}
  }),
]);
`;
}

export function generateProjectFiles(data: InitData, template: FrameworkTemplate): void {
	const root = join(process.cwd(), data.projectName);
	const templateFiles: Record<string, string> = {
		'package.json': packageJsonTemplate(data, template),
		[`vite.config.${data.variant}`]: viteConfigTemplate(data, template),
		[`src/main.${data.variant}`]: mainTemplate(data, template)
	};

	for (const [file, content] of Object.entries(template.injectionFiles(data))) {
		templateFiles[`src/injections/hello-world/${file}`] = content;
	}

	writeTemplateFiles(root, templateFiles);
	writeGitignoreFile(root);
	copyTemplateAssets(root, template.logo);

	if (data.variant === 'ts') createTypeScriptConfigFiles(root, template);
}
