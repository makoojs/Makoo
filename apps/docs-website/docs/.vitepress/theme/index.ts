import DefaultTheme from 'vitepress/theme';
import type { Theme } from 'vitepress';
import { h } from 'vue';
import MakooBreadcrumb from './components/MakooBreadcrumb.vue';
import MakooNavSectionLabel from './components/MakooNavSectionLabel.vue';
import MakooHome from './components/home/MakooHome.vue';
import { normalizeSitePath } from './locale';
import '@fontsource-variable/manrope';
import '@fontsource-variable/jetbrains-mono';
import './style.css';

export default {
	extends: DefaultTheme,
	Layout: () => h(DefaultTheme.Layout, null, {
		'doc-before': () => h(MakooBreadcrumb),
		'nav-bar-title-after': () => h(MakooNavSectionLabel)
	}),
	enhanceApp({ app, siteData }) {
		app.component('MakooHome', MakooHome);
		if (typeof window === 'undefined') return;

		const base = siteData.value.base || '/';
		const sitePath = normalizeSitePath(window.location.pathname, base);
		const hasRedirected = window.sessionStorage.getItem('makoo-locale-redirected') === 'true';
		const usesChinese =
			window.navigator.languages?.some((lang) => lang.toLowerCase().startsWith('zh')) ??
			window.navigator.language.toLowerCase().startsWith('zh');

		if (!hasRedirected && sitePath === '/' && usesChinese) {
			window.sessionStorage.setItem('makoo-locale-redirected', 'true');
			const baseHref = `${base.replace(/\/+$/, '')}/`;
			window.location.replace(`${baseHref}zh/`);
		}
	}
} satisfies Theme;
