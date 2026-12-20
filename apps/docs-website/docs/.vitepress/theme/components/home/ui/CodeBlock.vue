<script setup lang="ts">
import { computed } from 'vue';
import { highlightLines } from '../lib/highlight';

const props = withDefaults(defineProps<{ code: string; hot?: number[] }>(), { hot: () => [] });
const lines = computed(() => highlightLines(props.code));
</script>

<template>
	<Transition name="code" mode="out-in">
		<pre :key="code"><span v-for="(line, i) in lines" :key="i" class="ln" :class="{ hot: hot.includes(i) }" v-html="line" /></pre>
	</Transition>
</template>

<style scoped>
pre { margin: 0; padding: 14px 16px; font-size: 13px; line-height: 1.75; color: #e1d7ce; white-space: pre; overflow: hidden; }
.ln { display: block; margin: 0 -6px; padding: 0 6px; border-radius: 4px; transition: background 0.4s; }
.ln.hot { background: rgb(239 84 47 / 0.18); }
.code-enter-active, .code-leave-active { transition: opacity 0.25s, transform 0.25s var(--ease); }
.code-enter-from { opacity: 0; transform: translateY(6px); }
.code-leave-to { opacity: 0; transform: translateY(-6px); }
</style>
