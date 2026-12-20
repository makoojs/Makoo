<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { useHomeCopy } from '../lib/copy';
import { scrollToY } from '../lib/smoothScroll';
import BrandPanel from '../ui/BrandPanel.vue';
import CodeBlock from '../ui/CodeBlock.vue';
import HostPage, { type HostComment, type ToolbarView } from '../ui/HostPage.vue';
import MacWindow from '../ui/MacWindow.vue';
import AnimatedContent from '../vue-bits/AnimatedContent.vue';

type Status = 'idle' | 'waiting' | 'mounted' | 'bound' | 'collecting' | 'stopping';

const { t } = useHomeCopy();
const scenesMeta = [
	{ cam: { x: 24, y: 52, s: 1.38 }, key: 'inject()', code: `inject({\n  name: 'toolbar',\n  injectAt: '.player-controls',\n  component: Toolbar\n})` },
	{ cam: { x: 32, y: 40, s: 1.28 }, key: 'waiting', code: `inject({\n  name: 'toolbar',\n  injectAt: '.player-controls',\n  component: Toolbar,\n  timeout: 60000\n})` },
	{ cam: { x: 30, y: 46, s: 1.34 }, key: 'reinject: true', code: `inject({\n  name: 'toolbar',\n  injectAt: '.player-controls',\n  component: Toolbar,\n  reinject: true\n})` },
	{ cam: { x: 84, y: 34, s: 1.4 }, key: 'injectEach()', code: `injectEach({\n  name: 'badges',\n  injectAt: '.comment .author',\n  component: Badge\n})` },
	{ cam: { x: 62, y: 52, s: 1.18 }, key: 'listen()', code: `listeners: [\n  listen({\n    name: 'video-play',\n    listenAt: 'video',\n    type: 'play',\n    callback: onPlay\n  })\n]` },
	{ cam: { x: 50, y: 40, s: 1 }, key: 'dispose()', code: '' }
];
const steps = computed(() => scenesMeta.map((meta, i) => ({
	...meta,
	...t.value.story.steps[i],
	code: meta.code || `${t.value.story.cleanupComment}\ncore.dispose();`
})));

const posters = [
	'radial-gradient(120% 90% at 70% 20%, #3a4a6b 0%, #1b2233 45%, #0e1018 100%)',
	'radial-gradient(120% 90% at 30% 10%, #7a4a3a 0%, #2e1b22 45%, #120e10 100%)',
	'radial-gradient(120% 90% at 60% 30%, #2f5f5a 0%, #16302d 45%, #0b1312 100%)'
];

const active = ref(-1);
const camera = computed(() => {
	const { x, y, s } = scenesMeta[Math.max(active.value, 0)].cam;
	return { transformOrigin: `${x}% ${y}%`, transform: `scale(${s})` };
});
const progress = ref(0);
const stepEls = ref<HTMLElement[]>([]);
const stepsBox = ref<HTMLElement>();
const host = reactive({
	toolbar: 'none' as ToolbarView,
	loading: false,
	swapping: false,
	poster: posters[0],
	comments: [] as HostComment[],
	badgesFaded: false,
	panel: false,
	plays: 0,
	rippleKey: 0
});
const status = reactive<Record<'toolbar' | 'listener' | 'badges' | 'panel', Status | null>>({ toolbar: 'idle', listener: null, badges: null, panel: null });

let timers: number[] = [];
let seq = 0;
const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
const every = (ms: number, fn: () => void) => timers.push(window.setInterval(fn, ms));
const marked = () => host.comments.filter(c => c.badge).length;

function addComment(badge: boolean, badgeDelay = 180) {
	const list = t.value.host.list;
	const [name, color, text] = list[seq % list.length];
	const comment: HostComment = { id: seq++, name, color, text, badge: false };
	host.comments.push(comment);
	if (host.comments.length > 6) host.comments.shift();
	if (badge) at(badgeDelay, () => { const c = host.comments.find(x => x.id === comment.id); if (c) c.badge = true; });
}
function resetComments(n: number, badges: boolean) {
	host.comments = [];
	for (let i = 0; i < n; i++) addComment(false);
	if (badges) host.comments.forEach(c => { c.badge = true; });
	host.badgesFaded = false;
}
function mountToolbar() { host.toolbar = 'mounted'; status.toolbar = 'mounted'; }

const scenes: (() => void)[] = [
	() => {
		resetComments(3, false); host.panel = false; host.toolbar = 'none';
		Object.assign(status, { toolbar: 'waiting', listener: null, badges: null, panel: null });
		at(500, mountToolbar);
	},
	() => {
		resetComments(3, false); host.panel = false;
		Object.assign(status, { listener: null, badges: null, panel: null });
		const run = () => {
			host.loading = true; host.toolbar = 'waiting'; status.toolbar = 'waiting';
			at(1600, () => { host.loading = false; at(250, mountToolbar); });
		};
		run(); every(4200, run);
	},
	() => {
		resetComments(3, false); host.panel = false; mountToolbar();
		Object.assign(status, { listener: null, badges: null, panel: null });
		const run = () => {
			host.swapping = true; host.toolbar = 'none';
			at(350, () => { host.poster = posters[(posters.indexOf(host.poster) + 1) % posters.length]; host.swapping = false; host.toolbar = 'waiting'; status.toolbar = 'waiting'; });
			at(1300, mountToolbar);
		};
		at(700, run); every(3400, run);
	},
	() => {
		mountToolbar(); host.panel = true; host.comments = [];
		Object.assign(status, { listener: null, badges: 'collecting', panel: 'mounted' });
		[0, 1, 2].forEach(i => at(300 + i * 350, () => addComment(true)));
		every(2200, () => addComment(true));
	},
	() => {
		mountToolbar(); host.panel = true;
		if (!marked()) resetComments(4, true);
		Object.assign(status, { listener: 'waiting', badges: 'collecting', panel: 'mounted' });
		at(400, () => { status.listener = 'bound'; });
		const play = () => { host.rippleKey++; host.plays++; };
		at(900, play); every(1800, play);
	},
	() => {
		mountToolbar(); host.panel = true;
		if (!marked()) resetComments(4, true);
		Object.assign(status, { listener: 'bound', badges: 'collecting', panel: 'mounted' });
		at(700, () => { status.listener = 'idle'; });
		at(1000, () => { status.toolbar = status.badges = status.panel = 'stopping'; });
		at(1500, () => { host.toolbar = 'ghost'; host.badgesFaded = true; host.panel = false; });
		at(2000, () => { status.toolbar = status.badges = status.panel = 'idle'; });
	}
];

function go(i: number) {
	if (i === active.value) return;
	active.value = i;
	timers.forEach(id => { clearTimeout(id); clearInterval(id); });
	timers = [];
	host.loading = host.swapping = false;
	scenes[i]();
}

function onScroll() {
	const mid = innerWidth <= 1000 ? innerHeight * 0.72 : innerHeight / 2;
	let best = 0;
	let distance = Infinity;
	stepEls.value.forEach((el, i) => {
		const r = el.getBoundingClientRect();
		const d = Math.abs(r.top + r.height / 2 - mid);
		if (d < distance) { distance = d; best = i; }
	});
	go(best);
	const box = stepsBox.value?.getBoundingClientRect();
	if (box) progress.value = Math.max(0, Math.min(1, (mid - box.top) / box.height));
}

function jump(i: number) {
	const el = stepEls.value[i];
	scrollToY(el.getBoundingClientRect().top + scrollY - innerHeight / 2 + el.offsetHeight / 2);
}

onMounted(() => { addEventListener('scroll', onScroll, { passive: true }); onScroll(); });
onUnmounted(() => { removeEventListener('scroll', onScroll); timers.forEach(id => { clearTimeout(id); clearInterval(id); }); });
</script>

<template>
	<section class="story">
		<AnimatedContent :distance="50" :duration="1" class-name="w head">
			<h2 class="title">{{ t.story.title }}</h2>
			<p class="lead" v-html="t.story.lead" />
		</AnimatedContent>

		<nav class="chap">
			<div class="w links">
				<button v-for="(s, i) in steps" :key="s.name" type="button" :class="{ on: active === i }" @click="jump(i)"><small>0{{ i + 1 }}</small>{{ s.name }}</button>
			</div>
			<span class="prog" :style="{ width: `${progress * 100}%` }" />
		</nav>

		<div class="w grid">
			<div ref="stepsBox" class="steps">
				<div v-for="(s, i) in steps" :key="s.key" ref="stepEls" class="step" :class="{ on: active === i }">
					<span class="k">{{ s.key }}</span>
					<h3>{{ s.title }}</h3>
					<p>{{ s.text }}</p>
				</div>
			</div>
			<div class="vis">
				<BrandPanel height="min(620px, calc(100vh - 212px))" :angle="140">
					<div class="camera" :style="camera"><HostPage v-bind="host" :marked="marked()" /></div>
					<MacWindow title="src/main.ts" class="v-code"><CodeBlock :code="steps[Math.max(active, 0)].code" /></MacWindow>
					<MacWindow :title="t.story.injections" class="v-stat">
						<div class="rows">
							<div class="r"><span>toolbar</span><span class="st" :data-s="status.toolbar">{{ status.toolbar }}</span></div>
							<div class="r sub" :class="{ off: !status.listener }"><span>└ video-play</span><span class="st" :data-s="status.listener">{{ status.listener }}</span></div>
							<div class="r" :class="{ off: !status.badges }"><span>badges</span><span class="st" :data-s="status.badges">{{ status.badges }}</span></div>
							<div class="r" :class="{ off: !status.panel }"><span>panel</span><span class="st" :data-s="status.panel">{{ status.panel }}</span></div>
						</div>
					</MacWindow>
				</BrandPanel>
			</div>
		</div>
	</section>
</template>

<style scoped>
.story { position: relative; margin-top: 180px; }
.story :deep(.head) { text-align: center; }
.chap { position: sticky; top: var(--vp-nav-height); z-index: 40; height: 56px; margin-top: 64px; border-bottom: 1px solid var(--line); background: rgb(13 11 10 / 0.82); backdrop-filter: blur(16px); }
.links { display: flex; align-items: center; gap: 4px; height: 100%; }
.links button { display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 14px; border-radius: 999px; font-size: 14px; font-weight: 600; color: var(--fg-3); transition: color 0.3s, background 0.3s; }
.links button small { font: 400 11px/1 var(--mono); opacity: 0.7; }
.links button.on { color: var(--fg); background: rgb(255 240 230 / 0.07); }
.prog { position: absolute; left: 0; bottom: -1px; height: 1px; background: linear-gradient(90deg, var(--accent), var(--accent-2)); }
.grid { display: grid; grid-template-columns: 380px minmax(0, 1fr); gap: 72px; }
.steps { padding: 6vh 0 30vh; }
.step { display: flex; flex-direction: column; justify-content: center; min-height: 78vh; opacity: 0.22; transform: translateY(12px); transition: opacity 0.6s var(--ease), transform 0.6s var(--ease); }
.step.on { opacity: 1; transform: none; }
.k { font: 500 12px/1 var(--mono); color: var(--accent-2); }
.step h3 { margin: 14px 0 0; font-size: 30px; font-weight: 800; line-height: 1.3; letter-spacing: -0.02em; }
.step p { margin: 14px 0 0; font-size: 16px; line-height: 1.8; color: var(--fg-2); }
.vis { position: sticky; top: calc(var(--vp-nav-height) + 88px); display: flex; align-items: center; height: calc(100vh - var(--vp-nav-height) - 120px); min-height: 560px; }
.vis > * { width: 100%; }
.camera { position: absolute; inset: 0; transition: transform 1.1s var(--ease), transform-origin 1.1s var(--ease); }
.v-code { left: 3%; bottom: 28px; z-index: 3; width: 46%; }
.v-code :deep(pre) { font-size: 12px; line-height: 1.7; }
.v-stat { right: 3%; bottom: 28px; z-index: 3; width: 34%; }
.rows { padding: 8px 0; }
.r { display: grid; grid-template-columns: 1fr auto; max-height: 26px; overflow: hidden; padding: 0 14px; font: 400 12px/2.1 var(--mono); color: #e1d7ce; transition: opacity 0.4s, max-height 0.4s; }
.r.sub { padding-left: 28px; color: var(--fg-2); }
.r.off { opacity: 0; max-height: 0; }
@media (max-width: 959px) {
	.grid { grid-template-columns: 1fr; }
	.chap { display: none; }
	.vis { top: 0; z-index: 2; order: -1; height: auto; min-height: 0; padding: 12px 0; background: var(--bg); }
	.vis :deep(.backdrop) { height: 340px !important; }
	.camera { transform: none !important; }
	.steps { padding: 0 0 20vh; }
	.step { justify-content: flex-end; min-height: 62vh; padding-bottom: 24px; }
	.step h3 { font-size: 24px; }
	.v-code, .v-stat { display: none; }
}
</style>
