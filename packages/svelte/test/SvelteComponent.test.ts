import { type ComponentInjection, createMakoo, inject, injectEach, listen } from '@makoojs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { svelteAdapter } from '../src';
import SveltePanel from './components/SveltePanel.svelte';
import SvelteProps from './components/SvelteProps.svelte';

const playListener = () =>
	listen({ name: 'play', listenAt: '#play', type: 'click', callback: vi.fn() });

function addButton(id: string): void {
	const button = document.createElement('button');
	button.id = id;
	document.body.append(button);
}

function element(selector: string): HTMLElement {
	const target = document.querySelector<HTMLElement>(selector);
	if (!target) throw new Error(`Missing test element: ${selector}`);
	return target;
}

describe('Svelte components mounted by Core', () => {
	const controls: Array<{ remove(): void }> = [];
	let core: ReturnType<typeof createMakoo>;

	function panelInjection(): ComponentInjection {
		const injection = core.injection('panel');
		if (injection.kind !== 'component') throw new Error('Expected a component');
		return injection;
	}

	async function applyPanel(
		props: Record<string, unknown> = {},
		reinject = false
	): Promise<void> {
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SveltePanel,
				props,
				reinject,
				listeners: [playListener()]
			})
		]);
		controls.push(panelInjection());
		await vi.waitFor(() => expect(panelInjection().status).toBe('mounted'), { interval: 1 });
	}

	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
		core = createMakoo();
	});

	afterEach(async () => {
		for (const control of controls.splice(0))
			try {
				control.remove();
			} catch {}
		await Promise.resolve();
		vi.restoreAllMocks();
		document.body.replaceChildren();
	});

	it('passes props to a real Svelte component', async () => {
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SvelteProps,
				props: { title: 'hello' }
			})
		]);
		controls.push(panelInjection());

		await vi.waitFor(() => expect(panelInjection().status).toBe('mounted'), { interval: 1 });
		expect(element('#host').textContent).toBe('hello');
	});

	it('connects a same-name replacement to its own control and state', async () => {
		addButton('play');
		await applyPanel({ attachedName: 'play' });
		const oldPanel = panelInjection();
		expect(element('#host #attached').textContent).toBe('bound');
		oldPanel.remove();
		await vi.waitFor(() => expect(oldPanel.status).toBe('idle'), { interval: 1 });

		await applyPanel({ attachedName: 'play' });
		const replacement = panelInjection();
		await vi.waitFor(() => expect(element('#host #attached').textContent).toBe('bound'), {
			interval: 1
		});

		expect(() => oldPanel.start()).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
		);
		oldPanel.stop();
		expect(replacement.status).toBe('mounted');
		expect(element('#host #attached').textContent).toBe('bound');

		element('#host button').click();
		await vi.waitFor(
			() => {
				expect(replacement.status).toBe('idle');
				expect(element('#host').childElementCount).toBe(0);
			},
			{ interval: 1 }
		);
	});

	it('updates attached listener status through waiting, binding, and recovery', async () => {
		await applyPanel({ attachedName: 'play' }, true);
		const text = () => element('#host #attached').textContent;
		expect(text()).toBe('waiting');

		addButton('play');
		await vi.waitFor(() => expect(text()).toBe('bound'));
		element('#play').remove();
		await vi.waitFor(() => expect(text()).toBe('waiting'));

		addButton('play');
		await vi.waitFor(() => expect(text()).toBe('bound'));
		expect(panelInjection().status).toBe('mounted');
	});

	it('mounts Each Children and removes them through Core', async () => {
		core.apply([
			injectEach({
				name: 'badges',
				injectAt: '#host',
				adapter: svelteAdapter,
				component: SveltePanel,
				props: { title: 'badge' }
			})
		]);
		const badges = core.injection('badges');
		if (badges.kind !== 'component-each') throw new Error('Expected an Each injection');
		controls.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		expect(badges.children[0]?.status).toBe('mounted');
		expect(element('#host #title').textContent).toBe('badge');

		badges.remove();
		await vi.waitFor(() => expect(badges.children).toHaveLength(0), { interval: 1 });
	});
});
