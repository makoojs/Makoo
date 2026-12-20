<script setup lang="ts">
defineProps<{ title: string }>();
</script>

<template>
	<div class="win">
		<div class="win-h">
			<span class="dots"><i /><i /><i /></span>
			<span>{{ title }}</span>
			<div class="actions"><slot name="actions" /></div>
		</div>
		<slot />
	</div>
</template>

<style scoped>
.win { position: absolute; border-radius: 14px; overflow: hidden; text-align: left; background: rgb(16 12 10 / 0.8); backdrop-filter: blur(14px); box-shadow: inset 0 0 0 1px rgb(255 240 230 / 0.12), 0 30px 60px -20px rgb(0 0 0 / 0.7); }
.win-h { position: relative; display: flex; align-items: center; justify-content: center; height: 34px; border-bottom: 1px solid var(--line); font: 500 12px/1 var(--sans); color: var(--fg-3); }
.dots { position: absolute; left: 12px; display: flex; gap: 6px; }
.dots i { width: 9px; height: 9px; border-radius: 50%; background: rgb(255 240 230 / 0.14); }
.actions { position: absolute; right: 8px; display: flex; gap: 6px; }
</style>
