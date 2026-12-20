<script setup lang="ts">
import Grainient from '../vue-bits/Grainient.vue';

withDefaults(defineProps<{ height?: string; angle?: number }>(), { height: '520px', angle: 55 });

const colors = ['#120c0a', '#3a120c', '#9a2f17', '#ef542f', '#ffb08a'];
</script>

<template>
	<div class="panel">
		<div class="backdrop" :style="{ height }">
			<Grainient
				class="grain"
				:colors="colors"
				:angle="angle"
				:speed="0.6"
				:flow="0.7"
				:silk="0.45"
				:grain-amount="0.1"
				:contrast="1.05"
				:click-swirl="false"
			/>
			<slot />
		</div>
	</div>
</template>

<style scoped>
.panel { position: relative; padding: 14px; border-radius: 32px; background: rgb(255 240 230 / 0.03); box-shadow: inset 0 0 0 1px var(--line); }
.backdrop { position: relative; overflow: hidden; border-radius: 22px; isolation: isolate; background: #170f0c; }
.grain { position: absolute !important; inset: 0; z-index: -1; }
</style>
