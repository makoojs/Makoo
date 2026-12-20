<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import BrandPanel from '../ui/BrandPanel.vue';
import CodeBlock from '../ui/CodeBlock.vue';
import CopyCommand from '../ui/CopyCommand.vue';
import { useHomeCopy } from '../lib/copy';
import { frameworks } from '../lib/frameworks';
import MacWindow from '../ui/MacWindow.vue';
import AnimatedContent from '../vue-bits/AnimatedContent.vue';
import Magnet from '../vue-bits/Magnet.vue';
import PatternWaves from '../vue-bits/PatternWaves.vue';
import ShinyText from '../vue-bits/ShinyText.vue';
import SplitText from '../vue-bits/SplitText.vue';
import TextType from '../vue-bits/TextType.vue';

const { t, link } = useHomeCopy();
const code = `import { createMakoo, inject, injectEach } from '@makoojs/core';
import Toolbar from './Toolbar.vue';
import Badge from './Badge.vue';

const core = createMakoo();
core.apply([
  inject({
    name: 'toolbar',
    injectAt: '.player-controls',
    component: Toolbar,
    reinject: true
  }),
  injectEach({
    name: 'badges',
    injectAt: '.comment .author',
    component: Badge
  })
]);`;

const run = ref(0);
const booted = ref(false);
const hot = ref<number[]>([]);
const toolbar = ref<'waiting' | 'mounted'>('waiting');
const children = ref(0);
let timers: number[] = [];
const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));

// One loop: type `pnpm dev`, print the banner, then light up each declaration as it mounts.
function cycle() {
	timers.forEach(clearTimeout);
	timers = [];
	booted.value = false;
	hot.value = [];
	toolbar.value = 'waiting';
	children.value = 0;
	run.value++;
	at(1750, () => { booted.value = true; });
	at(2500, () => { hot.value = [6, 7, 8, 9, 10, 11]; toolbar.value = 'mounted'; });
	at(3400, () => { hot.value = [12, 13, 14, 15, 16]; });
	[0, 1, 2].forEach((i) => at(3600 + i * 260, () => { children.value = i + 1; }));
	at(9100, cycle);
}

onMounted(() => at(400, cycle));
onUnmounted(() => timers.forEach(clearTimeout));
</script>

<template>
	<section class="hero">
		<div class="waves" aria-hidden="true">
			<PatternWaves preset="silk" color="#ef542f" background-color="#0d0b0a" fade="center" :fade-size="0.55" :spacing="7" :mark-size="0.85" :scale="1.4" :speed="0.5" :opacity="0.7" />
		</div>
		<div class="w">
			<div><span class="pill"><b>v0.7.0</b><ShinyText text="Tampermonkey · Violentmonkey · ScriptCat" color="#b5a9a0" shine-color="#ffffff" :speed="3" /></span></div>
			<SplitText :key="t.hero.title" tag="h1" class-name="headline" :text="t.hero.title" effect="blur" accent-color="#ef542f" :delay="45" :duration="1" trigger="load" />
			<p class="intro">{{ t.hero.intro }}</p>
			<div class="cta">
				<Magnet :padding="40" :magnet-strength="4">
					<a class="btn btn-primary" :href="link('/docs/getting-started')">{{ t.hero.start }}<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 8h10M9 4l4 4-4 4" /></svg></a>
				</Magnet>
				<CopyCommand />
			</div>

			<AnimatedContent :distance="80" :duration="1.1" :blur="8" :delay="0.3" class-name="stage">
				<BrandPanel height="520px">
					<MacWindow title="src/main.ts" class="w-code"><CodeBlock :code="code" :hot="hot" /></MacWindow>
					<MacWindow :title="t.hero.terminal" class="w-term">
						<pre class="term"><span class="c-d">$ </span><TextType :key="run" text="pnpm dev" :typing-speed="90" :initial-delay="300" :loop="false" :show-cursor="!booted" cursor-style="block" as="span" /><template v-if="booted">

  <span class="c-p">◆</span> <span class="c-b c-c">Makoo v0.7.0</span>  <span class="c-d">dev</span>

  <span class="c-d">Local</span>     <span class="c-c">http://localhost:5173/</span>
  <span class="c-d">Runtime</span>   <span class="c-g">●</span> 1 browser runtime connected</template></pre>
					</MacWindow>
					<MacWindow :title="t.hero.injections" class="w-stat">
						<div class="rows">
							<div class="r"><span>toolbar</span><span class="st" :data-s="toolbar">{{ toolbar }}</span></div>
							<div class="r"><span>badges</span><span class="st" data-s="collecting">collecting</span></div>
							<TransitionGroup name="row">
								<div v-for="i in children" :key="i" class="r sub"><span>└ badges#{{ i - 1 }}</span><span class="st" data-s="mounted">mounted</span></div>
							</TransitionGroup>
						</div>
					</MacWindow>
				</BrandPanel>
			</AnimatedContent>

			<div class="fw">
				<small>{{ t.hero.adapters }}</small>
				<span v-for="f in frameworks" :key="f.name" :style="{ '--c': f.color }"><i v-html="f.logo" />{{ f.name }}</span>
			</div>
		</div>
	</section>
</template>

<style scoped>
.hero { position: relative; padding: 160px 0 0; text-align: center; isolation: isolate; overflow: hidden; }
.hero::before { content: ''; position: absolute; inset: -20% -10% auto; height: 110%; z-index: -2; background: radial-gradient(50% 45% at 50% 0%, rgb(239 84 47 / 0.25), transparent 70%); }
.waves { position: absolute; left: 0; right: 0; top: 40px; height: 720px; z-index: -1; -webkit-mask-image: linear-gradient(to bottom, transparent, #000 20%, #000 60%, transparent); mask-image: linear-gradient(to bottom, transparent, #000 20%, #000 60%, transparent); }
.pill { display: inline-flex; align-items: center; gap: 10px; height: 32px; padding: 0 14px 0 5px; border-radius: 999px; background: rgb(13 11 10 / 0.6); backdrop-filter: blur(8px); box-shadow: inset 0 0 0 1px var(--line-2); font-size: 13px; }
.pill b { height: 22px; padding: 0 9px; border-radius: 999px; background: var(--fg); color: var(--bg); font-size: 12px; line-height: 22px; }
.hero :deep(.headline) { margin: 26px auto 0; font-weight: 800; font-size: clamp(30px, 8.4vw, 76px); line-height: 1.08; letter-spacing: -0.035em; }
.intro { max-width: 560px; margin: 22px auto 0; font-size: 17px; line-height: 1.75; color: var(--fg-2); }
.cta { display: flex; justify-content: center; align-items: center; gap: 12px; margin-top: 36px; }
.hero :deep(.stage) { margin-top: 88px; }
.w-code { left: 6%; top: 56px; width: 47%; }
.w-term { right: 6%; top: 56px; width: 38%; }
.term { margin: 0; min-height: 150px; padding: 14px 16px; font-size: 12.5px; line-height: 1.75; color: #e1d7ce; white-space: pre; }
.w-stat { right: 10%; bottom: 44px; width: 34%; }
.rows { padding: 8px 0 10px; }
.r { display: grid; grid-template-columns: 1fr auto; padding: 0 16px; font: 400 12.5px/2.05 var(--mono); color: #e1d7ce; }
.r.sub { padding-left: 30px; color: var(--fg-2); }
.row-enter-active { transition: opacity 0.4s, transform 0.4s var(--ease); }
.row-enter-from { opacity: 0; transform: translateX(-8px); }
.fw { display: flex; justify-content: center; align-items: center; gap: 56px; margin-top: 72px; color: var(--fg-3); font-weight: 700; font-size: 18px; }
.fw span { display: inline-flex; align-items: center; gap: 10px; transition: color 0.2s; }
.fw span:hover { color: var(--fg); }
.fw i { display: grid; width: 20px; height: 20px; color: var(--fg-3); transition: color 0.25s; }
.fw i :deep(svg) { width: 100%; height: 100%; }
.fw span:hover i { color: var(--c); }
.fw small { font: 400 12px/1 var(--mono); }
@media (max-width: 959px) {
	.hero { padding-top: 96px; }
	.waves { top: -24px; }
	.w-code { left: 4%; width: 92%; }
	.w-code :deep(pre) { font-size: 11px; }
	.w-term, .w-stat { display: none; }
	.fw { flex-wrap: wrap; gap: 20px 32px; }
}
@media (max-width: 600px) {
	.hero { padding-top: 56px; }
	.intro { font-size: 15.5px; }
	.cta { flex-direction: column; }
	.hero :deep(.stage) { margin-top: 56px; }
}
</style>
