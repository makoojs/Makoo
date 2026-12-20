import {
	type ComponentInjection,
	createMakoo,
	inject,
	type ListenerInjection,
	type MakooRuntime
} from '@makoojs/core';
import { Component, type ComponentChildren, h, options } from 'preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preactAdapter } from '../src/PreactAdapter';
import { disposeAndWait } from './utils/disposeAndWait';

const preactMock = vi.hoisted(() => ({
	render: vi.fn(),
	actualRender: undefined as unknown as typeof import('preact').render
}));

vi.mock('preact', async (importOriginal) => {
	const actual = await importOriginal<typeof import('preact')>();
	preactMock.actualRender = actual.render;
	preactMock.render.mockImplementation(actual.render);
	return { ...actual, render: preactMock.render };
});

function Badge() {
	return h('span', null, 'Badge');
}

function listenForErrors() {
	const events: ErrorEvent[] = [];
	const previousDebounceRendering = options.debounceRendering;
	const previousRequestAnimationFrame = options.requestAnimationFrame;
	const scheduleReportingErrors = (callback: () => void) => {
		setTimeout(() => {
			try {
				callback();
			} catch (error) {
				window.dispatchEvent(
					new ErrorEvent('error', { error, message: String(error), cancelable: true })
				);
			}
		});
	};
	const listener = (event: Event) => {
		const errorEvent = event as ErrorEvent;
		events.push(errorEvent);
		errorEvent.preventDefault();
	};
	options.debounceRendering = scheduleReportingErrors;
	options.requestAnimationFrame = scheduleReportingErrors;
	window.addEventListener('error', listener);
	const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
	return {
		events,
		consoleError,
		stop: () => {
			window.removeEventListener('error', listener);
			options.debounceRendering = previousDebounceRendering;
			options.requestAnimationFrame = previousRequestAnimationFrame;
		}
	};
}

describe('PreactAdapter', () => {
	const cores: MakooRuntime[] = [];

	beforeEach(() => {
		document.body.innerHTML =
			'<section id="host"></section><section id="direct-host"></section>';
		preactMock.render.mockReset();
		preactMock.render.mockImplementation(preactMock.actualRender);
	});

	afterEach(async () => {
		await Promise.all(cores.splice(0).map(disposeAndWait));
		vi.restoreAllMocks();
		preactMock.render.mockReset();
	});

	function badgeOf(core: ReturnType<typeof createMakoo>): ComponentInjection {
		const found = core.injection('badge');
		if (found.kind !== 'component') throw new Error('Expected component');
		return found;
	}

	it('renders into the core container and unmounts that container on stop', async () => {
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: preactAdapter, component: Badge })
		]);
		const badge = badgeOf(core);
		const container = document.querySelector<HTMLElement>('#host > div');

		expect(container?.textContent).toBe('Badge');
		await vi.waitFor(() => expect(badge.status).toBe('mounted'), { interval: 1 });

		badge.stop();
		await vi.waitFor(
			() => expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0),
			{ interval: 1 }
		);
	});

	it('propagates a synchronous mount render failure without cleanup', async () => {
		const container = document.createElement('div');
		const injection: ComponentInjection = {
			kind: 'component',
			name: 'badge',
			status: 'mounted',
			lastError: undefined,
			attachedListeners: {},
			start() {},
			stop() {},
			remove() {},
			subscribe: () => () => {}
		};
		preactMock.render(h('p', null, 'existing'), container);
		const cause = new Error('render failed');
		preactMock.render.mockImplementationOnce(() => {
			throw cause;
		});

		await expect(
			preactAdapter.mount({
				component: Badge,
				props: undefined,
				container,
				injection,
				listener: () => ({}) as ListenerInjection
			})
		).rejects.toBe(cause);
		expect(container.textContent).toBe('existing');
	});

	it('reports a cleanup failure when clearing a failed lifecycle mount throws', async () => {
		const container = document.createElement('div');
		const injection: ComponentInjection = {
			kind: 'component',
			name: 'badge',
			status: 'mounted',
			lastError: undefined,
			attachedListeners: {},
			start() {},
			stop() {},
			remove() {},
			subscribe: () => () => {}
		};
		const cause = new Error('mount lifecycle failed');
		const unmountCause = new Error('cleanup failed');
		function Panel() {
			useLayoutEffect(() => {
				throw cause;
			}, []);
			return h('p', null, 'panel');
		}
		preactMock.render.mockImplementationOnce(preactMock.actualRender);
		preactMock.render.mockImplementationOnce(() => {
			throw unmountCause;
		});

		await expect(
			preactAdapter.mount({
				component: Panel,
				props: undefined,
				container,
				injection,
				listener: () => ({}) as ListenerInjection
			})
		).rejects.toMatchObject({
			code: 'MAKOO_MOUNT_CLEANUP_FAILED',
			details: { name: 'badge' },
			cause,
			errors: [unmountCause]
		});
	});

	it('rejects with an unmount failure unchanged', async () => {
		const cause = new Error('cleanup failed');
		const container = document.createElement('div');
		preactMock.render.mockImplementationOnce(() => {
			throw cause;
		});

		await expect(preactAdapter.unmount(container)).rejects.toBe(cause);
	});

	it('reports a render failure through Core with the original cause', async () => {
		const cause = new Error('render failed');
		preactMock.render.mockImplementationOnce(() => {
			throw cause;
		});
		const core = createMakoo();
		cores.push(core);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: preactAdapter, component: Badge })
		]);

		const badge = badgeOf(core);
		await vi.waitFor(() => expect(badge.status).toBe('failed'), { interval: 1 });
		expect(badge.lastError).toMatchObject({
			code: 'MAKOO_MOUNT_FAILED',
			cause
		});
	});

	it('reports a throwing container cleanup as a Core cleanup failure', async () => {
		const core = createMakoo();
		cores.push(core);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: preactAdapter, component: Badge })
		]);
		preactMock.render.mockImplementationOnce(() => {
			throw new Error('cleanup failed');
		});
		const badge = badgeOf(core);

		badge.stop();
		await vi.waitFor(() => expect(badge.status).toBe('failed'), { interval: 1 });
		expect(badge.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED' })]
		});
		badge.remove();
	});

	it('keeps only the first mount lifecycle error in Core and allows retry', async () => {
		const first = new Error('first layout failed');
		const second = new Error('second layout failed');
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		let shouldFail = true;
		function First() {
			useLayoutEffect(() => {
				if (shouldFail) throw first;
			}, []);
			return h('p', null, 'first');
		}
		function Second() {
			useLayoutEffect(() => {
				if (shouldFail) throw second;
			}, []);
			return h('p', null, 'second');
		}
		function Panel() {
			return h('div', null, h(First, null), h(Second, null));
		}
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: preactAdapter, component: Panel })
		]);
		const badge = badgeOf(core);

		await vi.waitFor(() => expect(badge.status).toBe('failed'), { interval: 1 });
		expect(badge.lastError).toMatchObject({ code: 'MAKOO_MOUNT_FAILED', cause: first });
		expect(badge.lastError).not.toHaveProperty('errors');
		expect(consoleError).not.toHaveBeenCalledWith(second);
		expect(document.querySelector('#host')?.childElementCount).toBe(0);
		shouldFail = false;
		badge.start();
		await vi.waitFor(() => expect(badge.status).toBe('mounted'));
		expect(badge.status).toBe('mounted');
		expect(document.querySelector('#host')?.textContent).toBe('firstsecond');
		badge.stop();
		await vi.waitFor(() => expect(badge.status).toBe('idle'), { interval: 1 });
	});

	it('keeps only the first unmount lifecycle error in Core and locks residue', async () => {
		const first = new Error('first layout cleanup failed');
		const second = new Error('second layout cleanup failed');
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		function First() {
			useLayoutEffect(
				() => () => {
					throw first;
				},
				[]
			);
			return h('p', null, 'first');
		}
		function Second() {
			useLayoutEffect(
				() => () => {
					throw second;
				},
				[]
			);
			return h('p', null, 'second');
		}
		function Panel() {
			return h('div', null, h(First, null), h(Second, null));
		}
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: preactAdapter, component: Panel })
		]);
		const badge = badgeOf(core);
		badge.stop();

		await vi.waitFor(() => expect(badge.status).toBe('failed'), { interval: 1 });
		expect(badge.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		expect(badge.lastError?.errors?.[0]).toMatchObject({
			code: 'MAKOO_UNMOUNT_FAILED',
			cause: first
		});
		expect(badge.lastError?.errors?.[0]).not.toHaveProperty('errors');
		expect(consoleError).not.toHaveBeenCalledWith(second);
		expect(document.querySelector('#host')?.childElementCount).toBe(0);
		badge.start();
		await vi.waitFor(() => expect(badge.status).toBe('waiting'), { interval: 1 });
		badge.remove();
	});

	it('pins Preact partial unmount when the first child cleanup throws', async () => {
		const cause = new Error('first child unmount failed');
		const createPanel = (cleanupLog: string[]) => {
			class First extends Component {
				componentWillUnmount() {
					cleanupLog.push('first');
					throw cause;
				}

				render() {
					return h('p', null, 'first');
				}
			}
			class Second extends Component {
				componentWillUnmount() {
					cleanupLog.push('second');
				}

				render() {
					return h('p', null, 'second');
				}
			}
			return function Panel() {
				return h('div', null, h(First, null), h(Second, null));
			};
		};
		const directCleanupLog: string[] = [];
		const directContainer = document.querySelector<HTMLElement>('#direct-host');
		if (!directContainer) throw new Error('Expected the direct host');
		preactMock.actualRender(h(createPanel(directCleanupLog), null), directContainer);
		let directThrown: unknown;
		try {
			preactMock.actualRender(null, directContainer);
		} catch (error) {
			directThrown = error;
		}
		const directHtml = directContainer.innerHTML;

		expect(directThrown).toBe(cause);
		expect(directCleanupLog).toEqual(['first']);
		expect(directHtml).toBe('<div><p>first</p><p>second</p></div>');

		const adapterCleanupLog: string[] = [];
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({
				name: 'badge',
				injectAt: '#host',
				adapter: preactAdapter,
				component: createPanel(adapterCleanupLog)
			})
		]);
		const badge = badgeOf(core);
		const adapterContainer = document.querySelector<HTMLElement>('#host > div');
		if (!adapterContainer) throw new Error('Expected the adapter container');

		badge.stop();

		await vi.waitFor(() => expect(badge.status).toBe('failed'), { interval: 1 });
		expect(adapterCleanupLog).toEqual(directCleanupLog);
		expect(adapterContainer.innerHTML).toBe(directHtml);
		expect(badge.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED', cause })]
		});
		badge.start();
		await vi.waitFor(() => expect(badge.status).toBe('waiting'), { interval: 1 });
		badge.remove();
	});

	it.each([
		'update',
		'event'
	] as const)('matches direct Preact output for live %s errors', async (phase) => {
		const cause = new Error(`${phase} failed`);
		function Panel() {
			const [failed, setFailed] = useState(false);
			if (phase === 'update' && failed) throw cause;
			return h(
				'button',
				{
					onClick: () => {
						if (phase === 'event') throw cause;
						setFailed(true);
					}
				},
				'run'
			);
		}
		const directCapture = listenForErrors();
		const directContainer = document.querySelector<HTMLElement>('#direct-host');
		if (!directContainer) throw new Error('Expected the direct host');
		preactMock.actualRender(h(Panel, null), directContainer);
		directContainer.querySelector('button')?.click();
		await vi.waitFor(() => expect(directCapture.events).toHaveLength(1));
		expect(directCapture.events[0].error).toBe(cause);
		const directOutput = {
			errors: directCapture.events.map(
				({ error, message, cancelable, defaultPrevented }) => ({
					error,
					message,
					cancelable,
					defaultPrevented
				})
			),
			consoleCalls: directCapture.consoleError.mock.calls.map((args) => [...args]),
			html: directContainer.innerHTML
		};
		directCapture.stop();
		directCapture.consoleError.mockClear();

		const adapterCapture = listenForErrors();
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: preactAdapter, component: Panel })
		]);
		const badge = badgeOf(core);
		document.querySelector<HTMLElement>('#host button')?.click();
		await vi.waitFor(() => expect(adapterCapture.events).toHaveLength(1));
		expect(adapterCapture.events[0].error).toBe(cause);
		const adapterContainer = document.querySelector<HTMLElement>('#host > div');
		const adapterOutput = {
			errors: adapterCapture.events.map(
				({ error, message, cancelable, defaultPrevented }) => ({
					error,
					message,
					cancelable,
					defaultPrevented
				})
			),
			consoleCalls: adapterCapture.consoleError.mock.calls.map((args) => [...args]),
			html: adapterContainer?.innerHTML ?? ''
		};

		expect(adapterOutput).toEqual(directOutput);
		await vi.waitFor(() => expect(badge.status).toBe('mounted'), { interval: 1 });
		expect(badge.lastError).toBeUndefined();
		badge.stop();
		await vi.waitFor(() => expect(badge.status).toBe('idle'), { interval: 1 });
		directCapture.stop();
		adapterCapture.stop();
	});

	it('matches direct Preact when useEffect throws after mount', async () => {
		const cause = new Error('passive effect failed');
		let effectsStarted = 0;
		function Panel() {
			useEffect(() => {
				effectsStarted++;
				throw cause;
			}, []);
			return h('p', null, 'panel');
		}
		const directCapture = listenForErrors();
		const directContainer = document.querySelector<HTMLElement>('#direct-host');
		if (!directContainer) throw new Error('Expected the direct host');
		preactMock.actualRender(h(Panel, null), directContainer);
		await vi.waitFor(() => expect(directCapture.events).toHaveLength(1));
		expect(directCapture.events[0].error).toBe(cause);
		const directOutput = {
			errors: directCapture.events.map(
				({ error, message, cancelable, defaultPrevented }) => ({
					error,
					message,
					cancelable,
					defaultPrevented
				})
			),
			html: directContainer.innerHTML
		};
		directCapture.stop();

		const adapterCapture = listenForErrors();
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: preactAdapter, component: Panel })
		]);
		const badge = badgeOf(core);
		await vi.waitFor(() => expect(adapterCapture.events).toHaveLength(1));
		expect(adapterCapture.events[0].error).toBe(cause);
		const adapterContainer = document.querySelector<HTMLElement>('#host > div');
		const adapterOutput = {
			errors: adapterCapture.events.map(
				({ error, message, cancelable, defaultPrevented }) => ({
					error,
					message,
					cancelable,
					defaultPrevented
				})
			),
			html: adapterContainer?.innerHTML ?? ''
		};

		expect(effectsStarted).toBe(2);
		expect(adapterOutput).toEqual(directOutput);
		await vi.waitFor(() => expect(badge.status).toBe('mounted'), { interval: 1 });
		expect(badge.lastError).toBeUndefined();
		adapterCapture.stop();
		badge.stop();
	});

	it('keeps errors caught by a user boundary out of Core', async () => {
		const caughtError = new Error('caught by user');
		class UserBoundary extends Component<
			{ children?: ComponentChildren },
			{ failed: boolean }
		> {
			state = { failed: false };

			componentDidCatch() {
				this.setState({ failed: true });
			}

			render() {
				return this.state.failed ? h('p', null, 'caught') : this.props.children;
			}
		}
		function Throwing({ cause }: { cause: Error }): never {
			throw cause;
		}
		function CaughtPanel() {
			return h(UserBoundary, null, h(Throwing, { cause: caughtError }));
		}
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({
				name: 'caught',
				injectAt: '#host',
				adapter: preactAdapter,
				component: CaughtPanel
			})
		]);
		const caught = core.injection('caught');
		if (caught.kind !== 'component') throw new Error('Expected a component injection');
		await vi.waitFor(() => expect(document.querySelector('#host')?.textContent).toBe('caught'));
		await vi.waitFor(() => expect(caught.status).toBe('mounted'), { interval: 1 });
		expect(document.querySelector('#host')?.textContent).toBe('caught');
		caught.stop();
		caught.remove();
	});

	it('routes a user-boundary rethrow to the adapter boundary', async () => {
		const rethrownError = new Error('rethrow by user');
		class UserBoundary extends Component<
			{ children?: ComponentChildren },
			{ failed: boolean }
		> {
			state = { failed: false };

			componentDidCatch(error: unknown) {
				throw error;
			}

			render() {
				return this.state.failed ? h('p', null, 'caught') : this.props.children;
			}
		}
		function Throwing(): never {
			throw rethrownError;
		}
		function RethrownPanel() {
			return h(UserBoundary, null, h(Throwing, null));
		}
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({
				name: 'badge',
				injectAt: '#host',
				adapter: preactAdapter,
				component: RethrownPanel
			})
		]);
		const badge = badgeOf(core);
		await vi.waitFor(() => expect(badge.status).toBe('failed'), { interval: 1 });
		expect(badge.lastError).toMatchObject({
			code: 'MAKOO_MOUNT_FAILED',
			cause: rethrownError
		});
		badge.remove();
	});

	it('leaves passive effect cleanup errors outside the Core unmount phase', async () => {
		const cause = new Error('passive cleanup failed');
		const cleanups = vi.fn();
		let effectsStarted = 0;
		function Panel() {
			useEffect(() => {
				effectsStarted++;
				return () => {
					cleanups();
					throw cause;
				};
			}, []);
			return h('p', null, 'panel');
		}
		const directCapture = listenForErrors();
		const directContainer = document.querySelector<HTMLElement>('#direct-host');
		if (!directContainer) throw new Error('Expected the direct host');
		preactMock.actualRender(h(Panel, null), directContainer);
		await vi.waitFor(() => expect(effectsStarted).toBe(1));
		preactMock.actualRender(null, directContainer);
		await vi.waitFor(() => expect(cleanups).toHaveBeenCalledTimes(1));
		await vi.waitFor(() => expect(directCapture.events).toHaveLength(1));
		expect(directCapture.events[0].error).toBe(cause);
		const directOutput = {
			errors: directCapture.events.map(
				({ error, message, cancelable, defaultPrevented }) => ({
					error,
					message,
					cancelable,
					defaultPrevented
				})
			),
			consoleCalls: directCapture.consoleError.mock.calls.map((args) => [...args]),
			html: directContainer.innerHTML
		};
		directCapture.stop();
		directCapture.consoleError.mockClear();

		const adapterCapture = listenForErrors();
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({
				name: 'badge',
				injectAt: '#host',
				adapter: preactAdapter,
				component: Panel
			})
		]);
		const badge = badgeOf(core);
		await vi.waitFor(() => expect(effectsStarted).toBe(2));
		badge.stop();
		await vi.waitFor(() => expect(cleanups).toHaveBeenCalledTimes(2));
		await vi.waitFor(() => expect(adapterCapture.events).toHaveLength(1));
		expect(adapterCapture.events[0].error).toBe(cause);
		const adapterOutput = {
			errors: adapterCapture.events.map(
				({ error, message, cancelable, defaultPrevented }) => ({
					error,
					message,
					cancelable,
					defaultPrevented
				})
			),
			consoleCalls: adapterCapture.consoleError.mock.calls.map((args) => [...args]),
			html: document.querySelector('#host')?.innerHTML ?? ''
		};

		await vi.waitFor(() => expect(badge.status).toBe('idle'), { interval: 1 });
		expect(badge.lastError).toBeUndefined();
		expect(adapterOutput).toEqual(directOutput);
		expect(cleanups).toHaveBeenCalledTimes(2);
		adapterCapture.stop();
	});
});
