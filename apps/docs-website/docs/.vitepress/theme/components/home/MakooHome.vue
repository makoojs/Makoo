<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import { withBase } from 'vitepress';
import { useHomeCopy } from './lib/copy';
import EndSection from './sections/EndSection.vue';
import FrameworkSection from './sections/FrameworkSection.vue';
import HeroSection from './sections/HeroSection.vue';
import { startSmoothScroll, stopSmoothScroll } from './lib/smoothScroll';
import StorySection from './sections/StorySection.vue';
import TerminalSection from './sections/TerminalSection.vue';

const { t, link, isChinese } = useHomeCopy();
onMounted(startSmoothScroll);
onUnmounted(stopSmoothScroll);
</script>

<template>
	<div class="mk-home" :lang="isChinese ? 'zh-CN' : 'en'">
		<HeroSection />
		<StorySection />
		<TerminalSection />
		<FrameworkSection />
		<EndSection />
		<footer class="w foot">
			<span class="brand"><img :src="withBase('/makoo-icon.svg')" alt="" />Makoo<em>{{ t.footer.license }}</em></span>
			<nav><a :href="link('/docs/')">{{ t.footer.docs }}</a><a :href="link('/api/core')">{{ t.footer.api }}</a><a href="https://github.com/makoojs/Makoo">GitHub</a></nav>
		</footer>
	</div>
</template>

<style scoped>
.foot { display: flex; justify-content: space-between; align-items: center; padding: 28px 0 44px; border-top: 1px solid var(--line); color: var(--fg-3); font-size: 13px; }
.foot nav { display: flex; gap: 22px; }
.foot a:hover { color: var(--fg); }
.brand { display: inline-flex; align-items: center; gap: 10px; color: var(--fg-2); font-weight: 700; }
.brand img { width: 20px; height: 20px; }
.brand em { font-style: normal; font-weight: 400; color: var(--fg-3); }
</style>
