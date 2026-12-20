export type Variant = 'ts' | 'js';
export type DependencyMode = 'npm' | 'local';
export type MakooFramework = 'Vue' | 'React' | 'Preact' | 'Svelte';

export type InitData = {
	projectName: string;
	scriptName: string;
	version: string;
	nameSpace: string;
	userScriptMatch: string;
	variant: Variant;
	framework: MakooFramework;
	dependencyMode: DependencyMode;
};

export type FrameworkTemplate = {
	color: string;
	dependencies: Record<string, string>;
	devDependencies: Record<string, string>;
	tsDevDependencies: Record<string, string>;
	typeCheck: string;
	vitePlugin: { import: string; call: string };
	dedupe: string[];
	externalGlobals?: { cliImports: string[]; code: string };
	/** Adapter export the entry passes to `inject()`; omitted when `makoo()` resolves it at build time. */
	adapter?: string;
	appFile: (variant: Variant) => string;
	injectionFiles: (data: InitData) => Record<string, string>;
	logo: string;
	tsconfig: {
		appInclude: string[];
		appTypes?: string[];
		appCompilerOptions?: Record<string, unknown>;
	};
};

export type HelloWorldTheme = {
	logoSize: string;
	gradient: string;
	shadow: string;
	hoverShadow: string;
};

export type MakooDependencyResult = {
	dependencies: Record<string, string>;
	devDependencies: Record<string, string>;
};
