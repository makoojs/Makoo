<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import BrandPanel from '../ui/BrandPanel.vue';
import MacWindow from '../ui/MacWindow.vue';
import AnimatedContent from '../vue-bits/AnimatedContent.vue';
import { useHomeCopy } from '../lib/copy';

const { t } = useHomeCopy();

// Text follows packages/cli/src/tui/DevTerminal.ts and renderInjections.ts.
const views = {
  home: `
  <span class="c-p">◆</span> <span class="c-b c-c">Makoo v0.7.0</span>  <span class="c-d">dev</span>

  <span class="c-d">Local</span>     <span class="c-c">http://localhost:5173/</span>
  <span class="c-d">Network</span>   <span class="c-d">use --host to expose</span>
  <span class="c-d">Runtime</span>   <span class="c-g">●</span> 1 browser runtime connected
  <span class="c-d">Logs</span>      <span class="c-d">0 new</span>

  <span class="c-b">Actions</span>
  <span class="c-b c-c">i</span>  Open installation page
  <span class="c-b c-c">t</span>  View runtime injections
  <span class="c-b c-c">l</span>  View logs
  <span class="c-b c-c">r</span>  Restart server
  <span class="c-b c-c">h</span>  Show help`,
  injections: `Runtime 1/1 · Client 1 · Makoo1

<span class="c-b c-p">Makoo Injections</span>

<span class="c-b">STATUS</span>        <span class="c-b">NAME</span>        <span class="c-b">KIND</span>
<span class="c-g">● mounted</span>     <span class="c-b c-c">toolbar</span>     <span class="c-p">component</span>
  <span class="c-g">● bound</span>       └ video-play  <span class="c-d">attached listener</span>
<span class="c-y">● collecting</span>  <span class="c-b c-c">badges</span>      <span class="c-p">component each</span>
  <span class="c-g">● mounted</span>     └ badges#0    <span class="c-d">child</span>
  <span class="c-g">● mounted</span>     └ badges#1    <span class="c-d">child</span>
  <span class="c-g">● mounted</span>     └ badges#2    <span class="c-d">child</span>
<span class="c-g">● mounted</span>     <span class="c-b c-c">panel</span>       <span class="c-p">component</span>

6 injections · <span class="c-g">5 mounted</span> · <span class="c-y">1 collecting</span>`
};
type View = keyof typeof views;

const view = ref<View>('home');
let auto = 0;
const stopAuto = () => clearInterval(auto);
const pick = (v: View) => { stopAuto(); view.value = v; };
const onKey = (e: KeyboardEvent) => {
	if (e.key === 't') pick(view.value === 'injections' ? 'home' : 'injections');
	if (e.key === 'h' || e.key === 'Escape') pick('home');
};
onMounted(() => { auto = window.setInterval(() => { view.value = view.value === 'home' ? 'injections' : 'home'; }, 4500); });
onUnmounted(stopAuto);
</script>

<template>
	<section class="w sec">
		<AnimatedContent :distance="50" :duration="1" class-name="head">
			<h2 class="title">{{ t.terminal.title }}</h2>
			<p class="lead" v-html="t.terminal.lead" />
		</AnimatedContent>
		<AnimatedContent :distance="80" :duration="1.1" :blur="8" class-name="stage">
			<BrandPanel height="520px" :angle="20">
				<MacWindow title="makoo dev" class="term">
					<template #actions>
						<button type="button" :aria-pressed="view === 'home'" @click="pick('home')"><kbd>h</kbd>{{ t.terminal.home }}</button>
						<button type="button" :aria-pressed="view === 'injections'" @click="pick('injections')"><kbd>t</kbd>{{ t.terminal.injections }}</button>
					</template>
					<Transition name="view" mode="out-in">
						<pre :key="view" tabindex="0" @keydown="onKey" v-html="views[view]" />
					</Transition>
				</MacWindow>
			</BrandPanel>
		</AnimatedContent>
	</section>
</template>

<style scoped>
.sec { margin-top: 160px; }
.sec :deep(.head) { text-align: center; }
.sec :deep(.stage) { margin-top: 56px; }
.term { left: 50%; top: 50%; width: min(760px, 86%); transform: translate(-50%, -50%); }
pre { min-height: 340px; margin: 0; padding: 14px 16px; font-size: 13px; line-height: 1.7; color: #d8d2ca; outline: none; white-space: pre; }
button { height: 24px; padding: 0 8px; border-radius: 6px; font: 400 11.5px/24px var(--mono); color: var(--fg-3); }
button kbd { margin-right: 6px; padding: 0 5px; border-radius: 4px; box-shadow: inset 0 0 0 1px var(--line-2); color: var(--fg); font: inherit; }
button[aria-pressed='true'] { background: rgb(255 240 230 / 0.08); color: var(--fg); }
.view-enter-active, .view-leave-active { transition: opacity 0.25s; }
.view-enter-from, .view-leave-to { opacity: 0; }
</style>
