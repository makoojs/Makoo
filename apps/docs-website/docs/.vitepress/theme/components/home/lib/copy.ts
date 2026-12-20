import { computed } from 'vue';
import { useData, withBase } from 'vitepress';
import { isChineseLocale } from '../../../locale';

const en = {
	hero: {
		title: 'Component-driven userscript framework',
		intro: 'Write components in Vue, React, Preact, or Svelte and inject them declaratively into the host DOM. Core takes over async target waiting, SPA node-replacement recovery, host event binding, and teardown.',
		start: 'Get started',
		terminal: 'Terminal',
		injections: 'Injections',
		adapters: 'Adapters'
	},
	story: {
		title: 'Declarative injection, managed lifecycle',
		lead: 'Pass declarations to <code>core.apply()</code>; Core tracks host DOM changes and drives every mount, recovery, and cleanup.',
		injections: 'Injections',
		cleanupComment: '// Stop and remove every injection in this instance',
		steps: [
			{ name: 'Mount', title: 'Declare the mount target', text: 'injectAt matches a host node with a CSS selector. Core appends an isolated component container inside it and hands mounting to the framework adapter.' },
			{ name: 'Wait', title: 'Async target waiting', text: 'While the target is missing, the injection stays waiting and observes DOM mutations. It times out after 15s by default (configurable via timeout), records MAKOO_TARGET_WAIT_TIMEOUT, and enters failed.' },
			{ name: 'Recover', title: 'Remount after detachment', text: 'When an SPA route change or partial re-render detaches the target, Core unmounts the old instance, finds the new target, and mounts a fresh instance.' },
			{ name: 'Each', title: 'Injection across dynamic node sets', text: 'Stays collecting and tracks every matching element, creating a child injection for existing and newly added nodes. A child unmounts when its node leaves the page.' },
			{ name: 'Listen', title: 'Host events and attached listeners', text: 'Bind native events on host page elements. Declared in a component’s listeners, they start once the component is mounted, unbind when it stops, and follow its reinject policy.' },
			{ name: 'Cleanup', title: 'Reverse-order teardown', text: 'Stopping unbinds attached listeners first, then calls the adapter’s unmount() in reverse registration order and removes the component container. A failing step does not block the rest.' }
		]
	},
	host: {
		title: 'City Night Timelapse · 4K',
		meta: '120K views · 3 days ago',
		channel: 'Night Walks',
		subscribers: '86K subscribers',
		subscribe: 'Subscribe',
		comments: 'Comments',
		count: '128',
		toolbar: ['Speed 1×', 'Snapshot', 'PiP'],
		badge: 'Marked',
		panel: 'Makoo panel',
		plays: 'play events',
		marked: 'Marked comments',
		timesSuffix: '',
		list: [
			['Lin', '#fbcfe8', 'The light trails at 2:00 are gorgeous. What settings did you use?'],
			['Zhe', '#bfdbfe', 'Which rooftop is this? I want the same spot.'],
			['Momo', '#bbf7d0', 'The music lines up perfectly with the cuts. Saved.'],
			['Yama', '#fde68a', '4K looks great. Looking forward to the sunrise one.'],
			['Zhou', '#ddd6fe', 'What interval did you shoot the timelapse at?'],
			['Rin', '#fecaca', 'Cleanest night shot I have seen.']
		] as [string, string, string][]
	},
	terminal: {
		title: 'Live status and diagnostics in the terminal',
		lead: 'With the <code>makooDev()</code> Vite plugin, <code>makoo dev</code> streams Core instances, the injection status tree, and diagnostics from the browser.',
		home: 'Home',
		injections: 'Injections'
	},
	frameworks: {
		title: 'Multi-framework adapters and in-component hooks',
		text: '<code>makoo()</code> marks Vue, React, and Preact components at build time so adapters resolve automatically (pass <code>svelteAdapter</code> for Svelte). Inside components, <code>useAttachedListener()</code> and <code>useListener()</code> read listener status reactively.',
		rendered: 'Rendered',
		label: 'Title listener: '
	},
	end: {
		title: 'Build your first component-driven script',
		lead: 'Scaffold a project, develop with hot updates on Vite and <code>vite-plugin-monkey</code>, and bundle a <code>.user.js</code>.',
		docs: 'Read the docs'
	},
	footer: { license: 'MIT License', docs: 'Docs', api: 'API' },
	copyLabel: 'Copy command'
};

const zh: typeof en = {
	hero: {
		title: '组件化的用户脚本框架',
		intro: '用 Vue、React、Preact 或 Svelte 编写组件，声明式注入宿主 DOM。异步目标等待、SPA 节点替换恢复、宿主事件绑定与卸载清理，由 Core 统一接管。',
		start: '开始使用',
		terminal: '终端',
		injections: '注入状态',
		adapters: 'Adapters'
	},
	story: {
		title: '声明式注入与生命周期管理',
		lead: '把声明传给 <code>core.apply()</code>，由 Core 追踪宿主 DOM 变动并驱动每次挂载、恢复与清理。',
		injections: '注入状态',
		cleanupComment: '// 停止并移除当前实例下的所有注入',
		steps: [
			{ name: '挂载', title: '声明挂载目标', text: '通过 injectAt 选择器匹配宿主节点，在节点内部追加独立的组件容器，交由框架适配器完成挂载。' },
			{ name: '等待', title: '异步目标等待', text: '目标节点未就绪时保持 waiting 并监听 DOM 变更；默认 15s 超时（可通过 timeout 配置），超时记录 MAKOO_TARGET_WAIT_TIMEOUT 并进入 failed。' },
			{ name: '恢复', title: '目标脱离后重挂载', text: 'SPA 路由切换或局部重绘导致目标脱离 DOM 时，自动卸载旧实例并重新查找目标挂载新实例。' },
			{ name: '批量', title: '动态节点集合注入', text: '保持 collecting 持续追踪所有匹配元素，为存量与新增节点分别创建 children 子注入；节点移除时对应子注入自动卸载。' },
			{ name: '监听', title: '宿主事件与附属监听', text: '绑定宿主页面元素的原生事件。声明在组件 listeners 内时，随组件 mounted 启动、随组件停止解绑，并沿用组件的 reinject 策略。' },
			{ name: '清理', title: '逆序卸载与容器清理', text: '停止时先解绑附属监听，再按注册逆序调用适配器 unmount() 并移除组件容器；单步清理抛错不阻塞其余步骤。' }
		]
	},
	host: {
		title: '城市夜景延时摄影 · 4K',
		meta: '12 万次观看 · 3 天前',
		channel: '夜行记录',
		subscribers: '8.6 万位订阅者',
		subscribe: '订阅',
		comments: '评论',
		count: '128 条',
		toolbar: ['倍速 1×', '截图', '画中画'],
		badge: '已标记',
		panel: 'Makoo 面板',
		plays: 'play 事件',
		marked: '已标记评论',
		timesSuffix: ' 次',
		list: [
			['林间', '#fbcfe8', '第 2 分钟的车流光轨太漂亮了，求拍摄参数。'],
			['阿哲', '#bfdbfe', '这是在哪栋楼顶拍的？想去同一个机位。'],
			['Momo', '#bbf7d0', '配乐和画面节奏卡得很准，收藏了。'],
			['山下', '#fde68a', '4K 看起来很舒服，期待下一期日出。'],
			['小周', '#ddd6fe', '延时的间隔设置是多少秒？'],
			['Rin', '#fecaca', '第一次看到这么干净的夜景。']
		]
	},
	terminal: {
		title: '终端实时状态与诊断',
		lead: '接入 <code>makooDev()</code> Vite 插件后，<code>makoo dev</code> 实时同步浏览器内的 Core 实例、注入状态树与诊断错误。',
		home: '首页',
		injections: '注入'
	},
	frameworks: {
		title: '多框架适配器与组件内 Hooks',
		text: '<code>makoo()</code> 在构建期自动标记并解析 Vue、React、Preact 组件适配器（Svelte 显式传入 <code>svelteAdapter</code>）。组件内通过 <code>useAttachedListener()</code>、<code>useListener()</code> 响应式读取监听状态。',
		rendered: '渲染结果',
		label: '标题监听：'
	},
	end: {
		title: '即刻构建组件化脚本',
		lead: '通过脚手架初始化项目，基于 Vite 与 <code>vite-plugin-monkey</code> 本地开发热更新并打包 <code>.user.js</code>。',
		docs: '阅读文档'
	},
	footer: { license: 'MIT License', docs: '文档', api: 'API' },
	copyLabel: '复制命令'
};

export function useHomeCopy() {
	const { lang, localeIndex } = useData();
	const isChinese = computed(() => isChineseLocale(localeIndex.value, lang.value));
	const t = computed(() => (isChinese.value ? zh : en));
	const link = (path: string) => withBase(isChinese.value ? `/zh${path}` : path);
	return { t, link, isChinese };
}
