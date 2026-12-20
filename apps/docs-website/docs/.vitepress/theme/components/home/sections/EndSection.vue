<script setup lang="ts">
import CopyCommand from '../ui/CopyCommand.vue';
import AnimatedContent from '../vue-bits/AnimatedContent.vue';
import LightRays from '../vue-bits/LightRays.vue';
import Magnet from '../vue-bits/Magnet.vue';
import SplitText from '../vue-bits/SplitText.vue';
import { useHomeCopy } from '../lib/copy';

const { t, link } = useHomeCopy();
</script>

<template>
	<section class="end">
		<div class="rays" aria-hidden="true">
			<LightRays rays-origin="bottom-center" rays-color="#ef542f" :rays-speed="0.8" :light-spread="0.9" :ray-length="1.6" :glow="0.8" :intensity="0.9" :mouse-influence="0.08" :click-pulse="false" />
		</div>
		<div class="w">
			<SplitText :key="t.end.title" tag="h2" class-name="title big" :text="t.end.title" effect="rise" accent-color="#ff8a5c" :delay="40" />
			<AnimatedContent :distance="30" :delay="0.4">
				<p v-html="t.end.lead" />
				<div class="cta">
					<Magnet :padding="40" :magnet-strength="4">
						<a class="btn btn-primary" :href="link('/docs/')">{{ t.end.docs }}<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 8h10M9 4l4 4-4 4" /></svg></a>
					</Magnet>
					<CopyCommand />
				</div>
			</AnimatedContent>
		</div>
	</section>
</template>

<style scoped>
.end { position: relative; margin-top: 140px; padding: 150px 0 170px; overflow: hidden; isolation: isolate; text-align: center; border-top: 1px solid var(--line); }
.rays { position: absolute; inset: 0; z-index: -1; }
.end :deep(.big) { font-size: clamp(36px, 4.4vw, 60px); }
p { margin: 18px 0 0; font-size: 17px; color: var(--fg-2); }
p :deep(code) { font-size: 15px; color: var(--fg); }
.cta { display: flex; justify-content: center; align-items: center; gap: 12px; margin-top: 36px; }
@media (max-width: 600px) { .cta { flex-direction: column; } }
</style>
