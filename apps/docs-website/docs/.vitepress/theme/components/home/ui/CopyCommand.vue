<script setup lang="ts">
import { onUnmounted, ref } from 'vue';
import { useHomeCopy } from '../lib/copy';

const command = 'pnpm dlx @makoojs/create-makoo';
const { t } = useHomeCopy();
const copied = ref(false);
let timer = 0;

async function copy() {
	await navigator.clipboard?.writeText(command);
	copied.value = true;
	clearTimeout(timer);
	timer = window.setTimeout(() => { copied.value = false; }, 1600);
}
onUnmounted(() => clearTimeout(timer));
</script>

<template>
	<button class="btn btn-ghost cmd" type="button" :aria-label="`${t.copyLabel} ${command}`" @click="copy">
		<span class="prompt">$</span>{{ command }}
		<span class="icon" :class="{ copied }">
			<Transition name="swap" mode="out-in">
				<svg v-if="copied" key="ok" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8.5 3 3 6-7" /></svg>
				<svg v-else key="copy" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="5" y="5" width="8.5" height="8.5" rx="1.5" /><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" /></svg>
			</Transition>
		</span>
	</button>
</template>

<style scoped>
.cmd { padding-right: 8px; white-space: nowrap; }
.prompt { color: var(--fg-3); }
.icon { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 999px; color: var(--fg-3); transition: color 0.2s, background 0.2s; }
.cmd:hover .icon { color: var(--fg); background: rgb(255 240 230 / 0.08); }
.icon.copied { color: var(--t-green); }
.icon svg { width: 15px; height: 15px; }
.swap-enter-active, .swap-leave-active { transition: opacity 0.15s, transform 0.15s; }
.swap-enter-from, .swap-leave-to { opacity: 0; transform: scale(0.6); }
@media (max-width: 600px) { .cmd { font-size: 12.5px; } }
</style>
