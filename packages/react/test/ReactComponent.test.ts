import {
	type ComponentInjection,
	createMakoo,
	inject,
	injectEach,
	type ListenerInjection,
	type ListenerStatus,
	listen,
	type MakooRuntime,
	type MountedInjection
} from '@makoojs/core';
import { createElement, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	type ReactMountAdapter,
	type ReactMountComponent,
	reactAdapter,
	useAttachedListener,
	useInjection
} from '../src';

function element(selector: string): HTMLElement {
	const target = document.querySelector<HTMLElement>(selector);
	if (!target) throw new Error(`Missing test element: ${selector}`);
	return target;
}

function addButton(id: string): void {
	const button = document.createElement('button');
	button.id = id;
	document.body.append(button);
}

const playListener = () =>
	listen({ name: 'play', listenAt: '#play', type: 'click', callback: vi.fn() });

describe('React components mounted by core', () => {
	const controls: Array<ComponentInjection | ListenerInjection> = [];
	let core: MakooRuntime;

	function panelInjection(): ComponentInjection {
		const injection = core.injection('panel');
		if (injection.kind !== 'component') throw new Error('Expected a component');
		return injection;
	}

	async function applyPanel(
		component: ReactMountComponent,
		reinject = false,
		componentAdapter: ReactMountAdapter = reactAdapter
	): Promise<void> {
		let committed = false;
		function CommitSignal() {
			useEffect(() => {
				committed = true;
			}, []);
			return createElement(component);
		}
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: componentAdapter,
				component: CommitSignal,
				reinject,
				listeners: [playListener()]
			})
		]);
		controls.push(panelInjection());
		await vi.waitFor(() => expect(committed).toBe(true));
		await vi.waitFor(() => expect(panelInjection().status).toBe('mounted'), { interval: 1 });
	}

	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
		core = createMakoo();
	});

	afterEach(() => {
		for (const control of controls.splice(0))
			try {
				control.remove();
			} catch {}
		vi.restoreAllMocks();
		document.body.replaceChildren();
	});

	it('passes props to a real component', async () => {
		function Panel({ title }: { title: string }) {
			return createElement('p', null, title);
		}
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: reactAdapter,
				component: Panel,
				props: { title: 'hello' }
			})
		]);
		controls.push(panelInjection());

		await vi.waitFor(() => expect(element('#host').textContent).toBe('hello'));
		await vi.waitFor(() => expect(panelInjection().status).toBe('mounted'), { interval: 1 });
		const status = panelInjection().status;
		expect(status).toBe('mounted');
	});

	it('connects a same-name replacement to its own control and state only', async () => {
		const received: MountedInjection[] = [];
		function Panel() {
			const control = useInjection();
			const play = useAttachedListener('play');
			received.push(control);
			return createElement('p', null, play.status);
		}
		addButton('play');
		await applyPanel(Panel);
		const oldPanel = panelInjection();
		oldPanel.remove();

		await applyPanel(Panel);
		const replacement = panelInjection();
		await vi.waitFor(() => expect(replacement.status).toBe('mounted'), { interval: 1 });
		expect(received.at(-1)?.stop).toBe(replacement.stop);
		expect(element('#host').textContent).toBe('bound');

		expect(() => oldPanel.start()).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
		);
		oldPanel.stop();
		expect(replacement.status).toBe('mounted');
		expect(element('#host').textContent).toBe('bound');
	});

	it('renders waiting, binding and local recovery with stable snapshots and no remount', async () => {
		let mounts = 0;
		const seen: ListenerStatus[] = [];
		function Panel() {
			const play = useAttachedListener('play');
			seen.push(play.status);
			useEffect(() => {
				mounts += 1;
			}, []);
			return createElement('p', null, play.status);
		}
		await applyPanel(Panel, true);
		const text = () => element('#host').textContent;
		await vi.waitFor(() => expect(text()).toBe('waiting'));
		expect(panelInjection().status).toBe('mounted');

		addButton('play');
		await vi.waitFor(() => expect(text()).toBe('bound'));
		const bound = panelInjection().attachedListeners.play?.status;
		expect(seen.at(-1)).toBe(bound);

		element('#play').remove();
		await vi.waitFor(() => expect(text()).toBe('waiting'));

		addButton('play');
		await vi.waitFor(() => expect(text()).toBe('bound'));
		expect(panelInjection().status).toBe('mounted');
		expect(mounts).toBe(1);
	});

	it('mounts injectEach children with status and removes them through core', async () => {
		function Badge() {
			return createElement('span', null, 'badge');
		}
		core.apply([
			injectEach({
				name: 'badges',
				injectAt: '#host',
				adapter: reactAdapter,
				component: Badge
			})
		]);
		const badges = core.injection('badges');
		if (badges.kind !== 'component-each') throw new Error('Expected component-each');
		await vi.waitFor(() => expect(element('#host').textContent).toBe('badge'));
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		expect(badges.children[0]?.status).toBe('mounted');
		expect(element('#host').textContent).toBe('badge');
		badges.remove();
		await vi.waitFor(() => expect(badges.children).toHaveLength(0));
		expect(badges.children).toHaveLength(0);
	});
});
