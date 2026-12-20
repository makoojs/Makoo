<script setup lang="ts">
import { withBase } from 'vitepress';
import { useHomeCopy } from '../lib/copy';

export type ToolbarView = 'none' | 'waiting' | 'mounted' | 'ghost';
export interface HostComment { id: number; name: string; color: string; text: string; badge: boolean }

defineProps<{
	toolbar: ToolbarView;
	loading: boolean;
	swapping: boolean;
	poster: string;
	comments: HostComment[];
	badgesFaded: boolean;
	panel: boolean;
	plays: number;
	marked: number;
	rippleKey: number;
}>();

const { t } = useHomeCopy();
</script>

<template>
	<div class="browser">
		<div class="chrome"><span class="dots"><i /><i /><i /></span><span class="addr">example.com/watch?v=8f2k</span><img :src="withBase('/makoo-icon.svg')" alt="" /></div>
		<div class="s-nav"><span class="s-logo"><i />Example Video</span><span class="s-search" /><span class="s-av" /></div>
		<div class="s-body">
			<div>
				<div class="player" :class="{ loading, swapping }" :style="{ '--poster': poster }">
					<span v-if="rippleKey" :key="rippleKey" class="ripple" />
					<div class="bar">
						<span class="prog"><i /></span>
						<div class="player-controls">
							<span class="play" /><span>1:24 / 6:10</span>
							<span v-if="toolbar === 'mounted'" class="g-tool"><b>{{ t.host.toolbar[0] }}</b><i /><b>{{ t.host.toolbar[1] }}</b><i /><b>{{ t.host.toolbar[2] }}</b></span>
							<span v-else-if="toolbar === 'waiting'" class="slot-wait" />
							<span v-else-if="toolbar === 'ghost'" class="slot-ghost" />
						</div>
						<div class="right"><i /><i /><i /></div>
					</div>
				</div>
				<div class="v-title">{{ t.host.title }}</div>
				<div class="v-meta">{{ t.host.meta }}</div>
				<div class="v-ch"><span class="av" /><div><b>{{ t.host.channel }}</b><small>{{ t.host.subscribers }}</small></div><span class="sub-btn">{{ t.host.subscribe }}</span></div>
			</div>
			<aside>
				<div class="cm-h">{{ t.host.comments }} <span>{{ t.host.count }}</span></div>
				<TransitionGroup tag="div" name="cm" class="cm-list">
					<div v-for="c in comments" :key="c.id" class="comment">
						<span class="av" :style="{ background: c.color }" />
						<div>
							<div class="author">{{ c.name }}<span v-if="c.badge" class="g-badge" :class="{ faded: badgesFaded }">{{ t.host.badge }}</span></div>
							<p>{{ c.text }}</p>
						</div>
					</div>
				</TransitionGroup>
			</aside>
		</div>
		<div class="g-panel" :class="{ off: !panel }">
			<header>{{ t.host.panel }}</header>
			<div class="row">{{ t.host.plays }} <b>{{ plays }}{{ t.host.timesSuffix }}</b></div>
			<div class="row">{{ t.host.marked }} <b>{{ marked }}</b></div>
		</div>
	</div>
</template>

<style scoped>
.browser { position: absolute; left: 7%; right: 7%; top: 44px; border-radius: 12px; overflow: hidden; background: #fff; color: #18181b; box-shadow: 0 40px 80px -24px rgb(0 0 0 / 0.6), 0 0 0 1px rgb(0 0 0 / 0.1); font-size: 12px; font-family: var(--font-body); }
.chrome { display: flex; align-items: center; gap: 10px; height: 32px; padding: 0 12px; background: #efedea; border-bottom: 1px solid #e0dcd7; }
.dots { display: flex; gap: 5px; }
.dots i { width: 9px; height: 9px; border-radius: 50%; background: #d3cec8; }
.addr { flex: 1; max-width: 300px; margin: 0 auto; height: 20px; display: flex; align-items: center; padding: 0 10px; border-radius: 5px; background: #fff; font-size: 11px; color: #57524d; }
.chrome img { width: 13px; height: 13px; }
.s-nav { display: flex; align-items: center; gap: 14px; height: 40px; padding: 0 14px; border-bottom: 1px solid #f0f0f1; }
.s-logo { display: flex; align-items: center; gap: 6px; font-weight: 800; font-size: 12.5px; letter-spacing: -0.02em; }
.s-logo i { width: 15px; height: 11px; border-radius: 3px; background: #18181b; }
.s-search { flex: 1; max-width: 220px; height: 24px; margin: 0 auto; border-radius: 999px; background: #f4f4f5; }
.s-av { width: 22px; height: 22px; border-radius: 50%; background: #e4e4e7; }
.s-body { display: grid; grid-template-columns: minmax(0, 1fr) 36%; gap: 16px; height: 330px; padding: 14px; }

.player { position: relative; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: var(--poster); transition: opacity 0.35s, filter 0.35s; }
.player::before { content: ''; position: absolute; left: 0; right: 0; bottom: 28%; height: 38%; background: repeating-linear-gradient(90deg, rgb(255 220 150 / 0.5) 0 2px, transparent 2px 8px, rgb(255 255 255 / 0.22) 8px 9px, transparent 9px 21px); -webkit-mask: linear-gradient(to top, #000 30%, transparent); mask: linear-gradient(to top, #000 30%, transparent); opacity: 0.7; }
.player.loading { filter: grayscale(1) brightness(1.9) contrast(0.3); }
.player.loading::after { content: ''; position: absolute; inset: 0; background: linear-gradient(100deg, transparent 30%, rgb(255 255 255 / 0.5) 50%, transparent 70%); background-size: 200% 100%; animation: shimmer 1.1s linear infinite; }
.player.swapping { opacity: 0; }
@keyframes shimmer { from { background-position: 150% 0; } to { background-position: -50% 0; } }
.ripple { position: absolute; left: 50%; top: 42%; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%; background: rgb(255 255 255 / 0.9); display: grid; place-items: center; opacity: 0; animation: rip 0.9s var(--ease); }
.ripple::after { content: ''; margin-left: 4px; border-left: 13px solid #18181b; border-top: 8px solid transparent; border-bottom: 8px solid transparent; }
@keyframes rip { 0% { opacity: 0; transform: scale(0.6); } 30% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(1.5); } }
.bar { position: absolute; left: 0; right: 0; bottom: 0; display: flex; align-items: center; justify-content: space-between; height: 36px; padding: 0 10px; background: linear-gradient(to top, rgb(0 0 0 / 0.75), transparent); color: #fff; font-size: 10px; }
.prog { position: absolute; left: 10px; right: 10px; top: 2px; height: 2px; border-radius: 2px; background: rgb(255 255 255 / 0.25); }
.prog i { display: block; width: 23%; height: 100%; background: #fff; }
.player-controls { display: flex; align-items: center; gap: 10px; }
.play { border-left: 8px solid #fff; border-top: 5px solid transparent; border-bottom: 5px solid transparent; }
.right { display: flex; gap: 9px; opacity: 0.8; }
.right i { width: 12px; height: 9px; border: 1.5px solid #fff; border-radius: 2px; }
.g-tool { display: flex; align-items: center; gap: 1px; height: 20px; padding: 0 2px; border-radius: 6px; background: var(--accent); box-shadow: 0 0 0 3px rgb(239 84 47 / 0.3), 0 0 24px rgb(239 84 47 / 0.6); animation: pop 0.45s var(--ease) both; }
.g-tool b { height: 16px; padding: 0 6px; border-radius: 4px; font-size: 9.5px; font-weight: 600; line-height: 16px; color: #fff; }
.g-tool i { width: 1px; height: 8px; background: rgb(255 255 255 / 0.4); }
.slot-wait, .slot-ghost { width: 84px; height: 18px; border-radius: 6px; border: 1px dashed rgb(255 255 255 / 0.7); }
.slot-wait { animation: blink 1s ease infinite; }
.slot-ghost { border-color: rgb(255 255 255 / 0.3); }
@keyframes blink { 50% { opacity: 0.3; } }
@keyframes pop { from { transform: scale(0.6); opacity: 0; } }

.v-title { margin: 10px 0 0; font-size: 13px; font-weight: 700; }
.v-meta { margin-top: 2px; color: #71717a; font-size: 10.5px; }
.v-ch { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.v-ch .av { width: 26px; height: 26px; border-radius: 50%; background: linear-gradient(135deg, #fde68a, #f59e0b); }
.v-ch b { display: block; font-size: 11px; }
.v-ch small { color: #71717a; font-size: 9.5px; }
.sub-btn { margin-left: auto; height: 24px; padding: 0 11px; border-radius: 999px; background: #18181b; color: #fff; font-size: 10.5px; font-weight: 600; line-height: 24px; }

.cm-h { display: flex; justify-content: space-between; font-weight: 700; font-size: 11.5px; }
.cm-h span { color: #a1a1aa; font-weight: 400; }
.cm-list { position: relative; display: flex; flex-direction: column; gap: 11px; height: 280px; margin-top: 10px; overflow: hidden; }
.comment { display: grid; grid-template-columns: 22px 1fr; gap: 8px; }
.comment .av { width: 22px; height: 22px; border-radius: 50%; }
.author { display: flex; align-items: center; gap: 5px; height: 15px; font-size: 10.5px; font-weight: 700; }
.comment p { margin: 1px 0 0; color: #52525b; font-size: 10.5px; line-height: 1.5; }
.cm-enter-active, .cm-leave-active, .cm-move { transition: all 0.45s var(--ease); }
.cm-enter-from { opacity: 0; transform: translateY(8px); }
.cm-leave-to { opacity: 0; transform: translateY(-8px); }
.cm-leave-active { position: absolute; }
.g-badge { height: 14px; padding: 0 5px; border-radius: 4px; background: var(--accent); color: #fff; font-size: 9px; font-weight: 600; line-height: 14px; box-shadow: 0 0 12px rgb(239 84 47 / 0.55); animation: pop 0.4s var(--ease) both; transition: opacity 0.4s; }
.g-badge.faded { opacity: 0; }

.g-panel { position: absolute; right: 12px; bottom: 12px; width: 168px; border-radius: 9px; overflow: hidden; background: #fff; box-shadow: 0 0 0 1px rgb(239 84 47 / 0.6), 0 0 30px rgb(239 84 47 / 0.35), 0 14px 30px -10px rgb(0 0 0 / 0.3); font-size: 10.5px; transition: opacity 0.5s var(--ease), transform 0.5s var(--ease); }
.g-panel.off { opacity: 0; transform: translateY(10px) scale(0.97); pointer-events: none; }
.g-panel header { height: 26px; padding: 0 9px; background: var(--accent); color: #fff; font-weight: 700; line-height: 26px; }
.row { display: flex; justify-content: space-between; padding: 6px 9px; border-top: 1px solid #f1f1f2; color: #3f3f46; }
.row:first-of-type { border-top: 0; }
.row b { font-variant-numeric: tabular-nums; }
@media (max-width: 959px) {
	.browser { left: 50%; right: auto; top: 24px; width: 640px; transform: translateX(-50%) scale(0.85); transform-origin: top center; }
}
@media (max-width: 700px) { .browser { transform: translateX(-50%) scale(0.62); } }
@media (max-width: 480px) { .browser { transform: translateX(-50%) scale(0.5); } }
</style>
