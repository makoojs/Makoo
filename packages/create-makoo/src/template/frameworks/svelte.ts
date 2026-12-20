import { ansi } from '../../terminal';
import { helloWorldStyle } from '../helloWorldStyle';
import type { FrameworkTemplate, InitData } from '../types';

export const svelteTemplate: FrameworkTemplate = {
	color: ansi.red,
	dependencies: {
		svelte: '^5.61.0'
	},
	devDependencies: {
		esbuild: '^0.28.2',
		vite: '^8.4.3',
		'@sveltejs/vite-plugin-svelte': '^7.3.3'
	},
	tsDevDependencies: {
		'svelte-check': '^4.8.0',
		typescript: '^6.0.3',
		'@types/node': '^26.6.12'
	},
	typeCheck: 'svelte-check --tsconfig ./tsconfig.app.json',
	vitePlugin: {
		import: "import { svelte } from '@sveltejs/vite-plugin-svelte';",
		call: 'svelte()'
	},
	dedupe: ['svelte'],
	adapter: 'svelteAdapter',
	appFile: () => 'App.svelte',
	injectionFiles: svelteInjectionFiles,
	logo: 'svelte.svg',
	tsconfig: {
		appTypes: ['svelte', 'vite/client'],
		appInclude: ['env.d.ts', 'src/**/*.ts', 'src/**/*.svelte'],
		appCompilerOptions: {
			verbatimModuleSyntax: true
		}
	}
};

function svelteInjectionFiles(data: InitData): Record<string, string> {
	return {
		'App.svelte': `<script${data.variant === 'ts' ? ' lang="ts"' : ''}>
import makooLogo from '../../../assets/makoo-icon.png';
import svelteLogo from '../../../assets/svelte.svg';

let count = $state(0);
</script>

<section class="makoo-hello-world">
  <div class="hero">
    <img src={svelteLogo} class="logo logo-framework" alt="Svelte logo" />
    <span class="hero-plus">+</span>
    <img src={makooLogo} class="logo logo-makoo" alt="Makoo logo" />
  </div>

  <div class="content">
    <h1>Makoo</h1>
    <p>Edit <code>App.svelte</code> and save to test HMR.</p>
  </div>

  <button type="button" class="counter" onclick={() => count += 1}>
    count is {count}
  </button>
</section>

<style>
${helloWorldStyle({
	logoSize: '80px',
	gradient: '#ff3e00, #c42f00',
	shadow: 'rgba(255, 62, 0, 0.24)',
	hoverShadow: 'rgba(255, 62, 0, 0.3)'
})}</style>
`
	};
}
