import { ansi } from '../../terminal';
import { helloWorldStyle } from '../helloWorldStyle';
import type { FrameworkTemplate, InitData } from '../types';

export const vueTemplate: FrameworkTemplate = {
	color: ansi.green,
	dependencies: {
		vue: '^3.5.47'
	},
	devDependencies: {
		esbuild: '^0.28.2',
		vite: '^8.4.3',
		'@vitejs/plugin-vue': '^6.1.1'
	},
	tsDevDependencies: {
		// vue-tsc still needs the compiler API that TypeScript 7 does not expose.
		typescript: '^6.0.3',
		'@types/node': '^26.6.12',
		'vue-tsc': '^3.4.1'
	},
	typeCheck: 'vue-tsc -b',
	vitePlugin: {
		import: "import vue from '@vitejs/plugin-vue';",
		call: 'vue()'
	},
	dedupe: ['vue'],
	externalGlobals: {
		cliImports: ['cdn'],
		code: `        build: {
          externalGlobals: {
            vue: cdn.jsdelivr('Vue', 'dist/vue.global.min.js')
          }
        },`
	},
	appFile: () => 'App.vue',
	injectionFiles: vueInjectionFiles,
	logo: 'vue.svg',
	tsconfig: {
		appInclude: ['env.d.ts', 'src/**/*.ts', 'src/**/*.vue']
	}
};

function vueInjectionFiles(data: InitData): Record<string, string> {
	return {
		'App.vue': `<script setup${data.variant === 'ts' ? ' lang="ts"' : ''}>
import { ref } from 'vue';
import makooLogo from '../../../assets/makoo-icon.png';
import vueLogo from '../../../assets/vue.svg';

const count = ref(0);
</script>

<template>
  <section class="makoo-hello-world">
    <div class="hero">
      <img :src="vueLogo" class="logo logo-framework" alt="Vue logo" />
      <span class="hero-plus">+</span>
      <img :src="makooLogo" class="logo logo-makoo" alt="Makoo logo" />
    </div>

    <div class="content">
      <h1>Makoo</h1>
      <p>Edit <code>App.vue</code> and save to test HMR.</p>
    </div>

    <button type="button" class="counter" @click="count += 1">
      count is {{ count }}
    </button>
  </section>
</template>

<style scoped>
${helloWorldStyle({
	logoSize: '80px',
	gradient: '#42b883, #35495e',
	shadow: 'rgba(66, 184, 131, 0.28)',
	hoverShadow: 'rgba(66, 184, 131, 0.34)'
})}</style>
`
	};
}
