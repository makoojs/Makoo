<script setup lang="ts">
import { computed, ref } from 'vue';
import BrandPanel from '../ui/BrandPanel.vue';
import CodeBlock from '../ui/CodeBlock.vue';
import MacWindow from '../ui/MacWindow.vue';
import AnimatedContent from '../vue-bits/AnimatedContent.vue';
import { useHomeCopy } from '../lib/copy';
import { frameworks as brands } from '../lib/frameworks';

// Code from docs/docs/status.md and docs/zh/docs/status.md.
const { t } = useHomeCopy();
const frameworks = computed(() => [
	{ ...brands[0], file: 'Panel.vue', code: `<script setup lang="ts">\nimport { useAttachedListener } from '@makoojs/vue';\n\nconst { status: titleStatus } = useAttachedListener('title-click');\n<\/script>\n\n<template>\n  <p>${t.value.frameworks.label}{{ titleStatus }}</p>\n</template>` },
	{ ...brands[1], file: 'Panel.tsx', code: `import { useAttachedListener } from '@makoojs/react';\n\nexport default function Panel() {\n  const { status: titleStatus } = useAttachedListener('title-click');\n  return <p>${t.value.frameworks.label}{titleStatus}</p>;\n}` },
	{ ...brands[2], file: 'Panel.tsx', code: `import { useAttachedListener } from '@makoojs/preact';\n\nexport default function Panel() {\n  const { status: titleStatus } = useAttachedListener('title-click');\n  return <p>${t.value.frameworks.label}{titleStatus}</p>;\n}` },
	{ ...brands[3], file: 'Panel.svelte', code: `<script lang="ts">\nimport { useAttachedListener } from '@makoojs/svelte';\n\nconst title = useAttachedListener('title-click');\n<\/script>\n\n<p>${t.value.frameworks.label}{title.status}</p>` }
]);
const current = ref(0);
</script>

<template>
	<section class="w sec">
		<AnimatedContent :distance="50" :duration="1" direction="horizontal" reverse class-name="copy">
			<h2 class="title">{{ t.frameworks.title }}</h2>
			<p v-html="t.frameworks.text" />
			<div class="tabs">
				<button v-for="(f, i) in frameworks" :key="f.name" type="button" :aria-selected="current === i" :style="{ '--c': f.color }" @click="current = i"><i v-html="f.logo" />{{ f.name }}</button>
			</div>
		</AnimatedContent>
		<AnimatedContent :distance="80" :duration="1.1" :blur="8">
			<BrandPanel height="480px" :angle="300">
				<MacWindow :title="frameworks[current].file" class="code"><CodeBlock :code="frameworks[current].code" /></MacWindow>
				<div class="preview">
					<small>{{ t.frameworks.rendered }}</small>
					<span class="chip"><i />{{ t.frameworks.label }}bound</span>
				</div>
			</BrandPanel>
		</AnimatedContent>
	</section>
</template>

<style scoped>
.sec { display: grid; grid-template-columns: 0.9fr 1.3fr; gap: 64px; align-items: center; margin-top: 160px; }
.title { font-size: 40px; }
p { margin: 18px 0 0; font-size: 17px; line-height: 1.8; color: var(--fg-2); }
p :deep(code) { font-size: 14.5px; color: var(--fg); }
.tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 32px; }
.tabs button { display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 16px; border-radius: 999px; box-shadow: inset 0 0 0 1px var(--line-2); font-weight: 700; font-size: 14px; color: var(--fg-2); transition: all 0.25s var(--ease); }
.tabs button i { display: grid; width: 16px; height: 16px; color: var(--c); }
.tabs button i :deep(svg) { width: 100%; height: 100%; }
.tabs button[aria-selected='true'] { background: var(--fg); color: var(--bg); box-shadow: none; }
.code { left: 5%; right: 5%; top: 40px; }
.code :deep(pre) { min-height: 236px; font-size: 12.5px; }
.preview { position: absolute; right: 7%; bottom: 36px; z-index: 2; padding: 14px 16px; border-radius: 14px; background: #fff; color: #18181b; box-shadow: 0 24px 50px -16px rgb(0 0 0 / 0.55); }
.preview small { display: block; margin-bottom: 10px; font: 400 11px/1 var(--mono); color: #a1a1aa; }
.chip { display: inline-flex; align-items: center; gap: 10px; height: 34px; padding: 0 14px; border-radius: 9px; background: var(--accent); color: #fff; font-size: 13px; font-weight: 600; box-shadow: 0 0 24px rgb(239 84 47 / 0.5); }
.chip i { width: 7px; height: 7px; border-radius: 50%; background: #b9f5cc; box-shadow: 0 0 8px #b9f5cc; }
@media (max-width: 959px) { .sec { grid-template-columns: 1fr; } }
</style>
