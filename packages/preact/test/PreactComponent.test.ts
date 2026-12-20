import {
	type ComponentInjection,
	createMakoo,
	inject,
	injectEach,
	type ListenerStatus,
	listen,
	type MakooRuntime
} from '@makoojs/core';
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	type PreactMountAdapter,
	type PreactMountComponent,
	preactAdapter,
	useAttachedListener,
	useInjection
} from '../src';
import { disposeAndWait } from './utils/disposeAndWait';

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

describe('Preact components mounted by core', () => {
	const cores: MakooRuntime[] = [];
	let core: MakooRuntime;

	function panelInjection(): ComponentInjection {
		const injection = core.injection('panel');
		if (injection.kind !== 'component') throw new Error('Expected a component');
		return injection;
	}

	async function applyPanel(
		component: PreactMountComponent,
		reinject = false,
		componentAdapter: PreactMountAdapter = preactAdapter
	): Promise<void> {
		await act(async () => {
			core.apply([
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: componentAdapter,
					component,
					reinject,
					listeners: [playListener()]
				})
			]);
		});
		await vi.waitFor(() => expect(panelInjection().status).toBe('mounted'), { interval: 1 });
	}

	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section>';
		core = createMakoo();
		cores.push(core);
	});

	afterEach(async () => {
		await Promise.all(cores.splice(0).map(disposeAndWait));
		vi.restoreAllMocks();
		document.body.replaceChildren();
	});

	it('passes props to a real component', async () => {
		function Panel({ title }: { title: string }) {
			return h('p', null, title);
		}
		await act(async () => {
			core.apply([
				inject({
					name: 'panel',
					injectAt: '#host',
					adapter: preactAdapter,
					component: Panel,
					props: { title: 'hello' }
				})
			]);
		});

		expect(element('#host').textContent).toBe('hello');
	});

	it('connects a same-name replacement to its own control and state only', async () => {
		function Panel() {
			const control = useInjection();
			const play = useAttachedListener('play');
			return h('button', { type: 'button', onClick: control.stop }, play.status);
		}
		addButton('play');
		await applyPanel(Panel);
		const oldPanel = panelInjection();
		await act(async () => oldPanel.remove());

		await applyPanel(Panel);
		const replacement = panelInjection();
		await vi.waitFor(() => expect(element('#host').textContent).toBe('bound'), {
			interval: 1
		});

		expect(() => oldPanel.start()).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
		);
		await act(async () => oldPanel.stop());
		expect(replacement.status).toBe('mounted');
		expect(element('#host').textContent).toBe('bound');

		await act(async () => element('#host button').click());
		await vi.waitFor(
			() => {
				expect(replacement.status).toBe('idle');
				expect(element('#host').childElementCount).toBe(0);
			},
			{ interval: 1 }
		);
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
			return h('p', null, play.status);
		}
		await applyPanel(Panel, true);
		const text = () => element('#host').textContent;
		expect(text()).toBe('waiting');
		expect(panelInjection().status).toBe('mounted');

		await act(async () => addButton('play'));
		expect(text()).toBe('bound');
		const bound = panelInjection().attachedListeners.play?.status;
		expect(seen.at(-1)).toBe(bound);

		await act(async () => element('#play').remove());
		expect(text()).toBe('waiting');

		await act(async () => addButton('play'));
		expect(text()).toBe('bound');
		expect(panelInjection().status).toBe('mounted');
		expect(mounts).toBe(1);
	});

	it('mounts injectEach children with status and removes them through core', async () => {
		function Badge() {
			return h('span', null, 'badge');
		}
		await act(async () => {
			core.apply([
				injectEach({
					name: 'badges',
					injectAt: '#host',
					adapter: preactAdapter,
					component: Badge
				})
			]);
		});
		const badges = core.injection('badges');
		if (badges.kind !== 'component-each') throw new Error('Expected component-each');
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		expect(badges.children[0]?.status).toBe('mounted');
		expect(element('#host').textContent).toBe('badge');
		await act(async () => {
			badges.remove();
		});
		await vi.waitFor(() => expect(badges.children).toHaveLength(0), { interval: 1 });
	});
});
