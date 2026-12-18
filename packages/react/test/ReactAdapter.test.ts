import {
	type ComponentInjection,
	createMakoo,
	inject,
	type ListenerInjection,
	type MakooError
} from '@makoojs/core';
import {
	Component,
	createElement,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useState
} from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ReactMountComponent, reactAdapter } from '../src/ReactAdapter';

const reactDomClientMock = vi.hoisted(() => {
	const root = {
		render: vi.fn(),
		unmount: vi.fn()
	};
	return {
		root,
		actualCreateRoot: undefined as unknown as typeof import('react-dom/client').createRoot,
		createRoot: vi.fn(
			(_container: HTMLElement, _options: { onUncaughtError: (error: unknown) => void }) =>
				root as unknown as Root
		)
	};
});

vi.mock('react-dom/client', async (importOriginal) => {
	const actual = await importOriginal<typeof import('react-dom/client')>();
	reactDomClientMock.actualCreateRoot = actual.createRoot;
	return { ...actual, createRoot: reactDomClientMock.createRoot };
});

function Badge() {
	return 'Badge';
}

describe('ReactAdapter', () => {
	beforeEach(() => {
		document.body.innerHTML = '<section id="host"></section><section id="host2"></section>';
		// jsdom lacks reportError; dispatch the error event a browser would.
		vi.stubGlobal('reportError', (error: unknown) => {
			window.dispatchEvent(new ErrorEvent('error', { cancelable: true, error }));
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		reactDomClientMock.createRoot.mockReset();
		reactDomClientMock.createRoot.mockImplementation(
			() => reactDomClientMock.root as unknown as Root
		);
		reactDomClientMock.root.render.mockReset();
		reactDomClientMock.root.unmount.mockReset();
	});

	function badgeOf(core: ReturnType<typeof createMakoo>): ComponentInjection {
		const found = core.injection('badge');
		if (found.kind !== 'component') throw new Error('Expected component');
		return found;
	}

	function mountParams(
		component: ReactMountComponent = Badge,
		container = document.createElement('div')
	) {
		return {
			component,
			props: undefined,
			container,
			injection: {
				kind: 'component' as const,
				name: 'badge',
				status: 'waiting' as const,
				lastError: undefined,
				attachedListeners: {},
				start() {},
				stop() {},
				remove() {},
				subscribe: () => () => {}
			},
			listener: () => ({}) as ListenerInjection
		};
	}

	it('creates its root in the core container and unmounts that root on stop', async () => {
		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const core = createMakoo();
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: reactAdapter, component: Badge })
		]);
		const badge = badgeOf(core);

		expect(badge.status).toBe('waiting');
		await vi.waitFor(() => expect(document.querySelector('#host')?.textContent).toBe('Badge'));
		await vi.waitFor(() => expect(badge.status).toBe('mounted'), { interval: 1 });

		badge.stop();
		await vi.waitFor(() => expect(document.querySelector('#host')?.childElementCount).toBe(0), {
			interval: 1
		});
	});

	it('resolves mount after React commits the first render', async () => {
		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const container = document.createElement('div');

		const root = await reactAdapter.mount(mountParams(Badge, container));

		expect(container.textContent).toBe('Badge');
		await reactAdapter.unmount(root);
	});

	it('rethrows a createRoot failure unchanged, including a non-Error cause', async () => {
		reactDomClientMock.createRoot.mockImplementationOnce(() => {
			throw 'boom';
		});

		await expect(reactAdapter.mount(mountParams())).rejects.toBe('boom');
	});

	it('unmounts the root when the first commit fails and reports a failed cleanup', async () => {
		const cause = new Error('render failed');
		const releaseCause = new Error('root unmount failed');
		reactDomClientMock.createRoot.mockImplementation((container, options) => {
			const root = reactDomClientMock.actualCreateRoot(container, options);
			return {
				render: (children) => root.render(children),
				unmount: () => {
					root.unmount();
					throw releaseCause;
				}
			};
		});
		function Panel(): never {
			throw cause;
		}

		await expect(reactAdapter.mount(mountParams(Panel))).rejects.toMatchObject({
			code: 'MAKOO_MOUNT_CLEANUP_FAILED',
			cause,
			errors: [releaseCause]
		});
	});

	it('rejects with an unmount failure unchanged', async () => {
		const cause = new Error('root unmount failed');
		const root = {
			unmount: vi.fn(() => {
				throw cause;
			})
		} as unknown as Root;

		await expect(reactAdapter.unmount(root)).rejects.toBe(cause);
	});

	it('reports a render failure through core with the original cause', async () => {
		const cause = new Error('render failed');
		let failing = true;
		function Panel() {
			if (failing) throw cause;
			return createElement('p', null, 'panel');
		}
		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const core = createMakoo();
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: reactAdapter, component: Panel })
		]);

		const badge = badgeOf(core);
		await vi.waitFor(() => expect(badge.status).toBe('failed'), { interval: 1 });
		expect(badge.lastError).toMatchObject({
			code: 'MAKOO_MOUNT_FAILED',
			cause
		});
		failing = false;
		badge.start();
		await vi.waitFor(() => expect(badge.status).toBe('mounted'));
		badge.stop();
		await vi.waitFor(() => expect(badge.status).toBe('idle'), { interval: 1 });
	});

	it('reports a throwing root unmount as a cleanup failure in core', async () => {
		const cause = new Error('root unmount failed');
		reactDomClientMock.createRoot.mockImplementation((container, options) => {
			const root = reactDomClientMock.actualCreateRoot(container, options);
			return {
				render: (children) => root.render(children),
				unmount: () => {
					root.unmount();
					throw cause;
				}
			};
		});
		const core = createMakoo();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: reactAdapter, component: Badge })
		]);
		const badge = badgeOf(core);
		await vi.waitFor(() => expect(badge.status).toBe('mounted'), { interval: 1 });

		badge.stop();
		await vi.waitFor(() => expect(badge.status).toBe('failed'), { interval: 1 });
		expect(badge.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED', cause })]
		});
		// Cleanup failure locks only the host element; restarting skips it and waits.
		badge.start();
		await vi.waitFor(() => expect(badge.status).toBe('waiting'), { interval: 1 });
		badge.remove();
	});

	it('reports a cleanup error from a stop inside another React effect through Core', async () => {
		const cleanupError = new Error('cleanup error');
		const errors: unknown[] = [];
		const listener = (event: Event) => {
			const errorEvent = event as ErrorEvent;
			errors.push(errorEvent.error);
			errorEvent.preventDefault();
		};
		window.addEventListener('error', listener);
		let statusAfterStop: ComponentInjection['status'] | undefined;
		let committed = false;
		function Panel() {
			useEffect(() => {
				committed = true;
				return () => {
					throw cleanupError;
				};
			}, []);
			return createElement('p', null, 'panel');
		}
		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const core = createMakoo();
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: reactAdapter, component: Panel })
		]);
		const badge = badgeOf(core);
		await vi.waitFor(() => expect(committed).toBe(true));
		function Stopper() {
			useEffect(() => {
				// Scope teardown is async: Core calls unmount after this effect returns, when React is no longer committing.
				badge.stop();
				statusAfterStop = badge.status;
			}, []);
			return null;
		}
		const triggerRoot = reactDomClientMock.actualCreateRoot(document.createElement('div'));
		triggerRoot.render(createElement(Stopper));
		await vi.waitFor(() => expect(statusAfterStop).toBe('stopping'), { interval: 1 });
		await vi.waitFor(() => expect(badge.status).toBe('failed'), { interval: 1 });
		expect(badge.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED' })]
		});
		expect((badge.lastError?.errors?.[0] as MakooError | undefined)?.cause).toBe(cleanupError);
		expect(errors).toEqual([]);
		badge.start();
		await vi.waitFor(() => expect(badge.status).toBe('waiting'), { interval: 1 });
		expect(document.querySelector<HTMLElement>('#host')?.childElementCount).toBe(0);
		triggerRoot.unmount();
		window.removeEventListener('error', listener);
		badge.remove();
	});

	it.each([
		'render',
		'layout'
	] as const)('rejects a first-commit %s error and clears the container', async (phase) => {
		const cause = new Error(`${phase} failed`);
		const reportErrorSpy = vi.fn();
		vi.stubGlobal('reportError', reportErrorSpy);
		function Panel() {
			useLayoutEffect(() => {
				if (phase === 'layout') throw cause;
			}, []);
			if (phase === 'render') throw cause;
			return createElement('p', null, 'panel');
		}
		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const container = document.createElement('div');

		await expect(reactAdapter.mount(mountParams(Panel, container))).rejects.toBe(cause);
		expect(container.innerHTML).toBe('');
		expect(reportErrorSpy).not.toHaveBeenCalled();
	});

	it('keeps only the first error of the first commit and reports later ones', async () => {
		const first = new Error('first layout failed');
		const second = new Error('second layout failed');
		const reportErrorSpy = vi.fn();
		vi.stubGlobal('reportError', reportErrorSpy);
		function First() {
			useLayoutEffect(() => {
				throw first;
			}, []);
			return null;
		}
		function Second() {
			useLayoutEffect(() => {
				throw second;
			}, []);
			return null;
		}
		function Panel() {
			return createElement('div', null, createElement(First), createElement(Second));
		}
		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const container = document.createElement('div');

		await expect(reactAdapter.mount(mountParams(Panel, container))).rejects.toBe(first);
		expect(reportErrorSpy).toHaveBeenCalledExactlyOnceWith(second);
		expect(container.innerHTML).toBe('');
	});

	it('matches direct React output for a first useEffect error after mount', async () => {
		const cause = new Error('effect failed');
		function Panel() {
			useEffect(() => {
				throw cause;
			}, []);
			return createElement('p', null, 'panel');
		}
		const uncaught: unknown[] = [];
		const listener = (event: Event) => {
			const errorEvent = event as ErrorEvent;
			uncaught.push(errorEvent.error);
			errorEvent.preventDefault();
		};
		window.addEventListener('error', listener);
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const directContainer = document.createElement('div');
		document.body.append(directContainer);
		const directRoot = reactDomClientMock.actualCreateRoot(directContainer);
		directRoot.render(createElement(Panel));
		await vi.waitFor(() => expect(uncaught).toHaveLength(1));
		const directOutput = {
			errors: [...uncaught],
			consoleCalls: consoleError.mock.calls.map((args) => [...args]),
			html: directContainer.innerHTML
		};
		uncaught.length = 0;
		consoleError.mockClear();

		const host = document.querySelector<HTMLElement>('#host');
		if (!host) throw new Error('Expected the host');
		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const core = createMakoo();
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: reactAdapter, component: Panel })
		]);
		await vi.waitFor(() => expect(uncaught).toHaveLength(1));
		const badge = badgeOf(core);
		const adapterOutput = {
			errors: [...uncaught],
			consoleCalls: consoleError.mock.calls.map((args) => [...args]),
			html: host.querySelector('div')?.innerHTML ?? ''
		};

		expect(adapterOutput).toEqual(directOutput);
		expect(badge.status).toBe('mounted');
		expect(badge.lastError).toBeUndefined();
		directRoot.unmount();
		badge.stop();
		await vi.waitFor(() => expect(badge.status).toBe('idle'), { interval: 1 });
		window.removeEventListener('error', listener);
	});

	it.each([
		'update',
		'event'
	] as const)('matches direct React output for live %s errors', async (phase) => {
		const cause = new Error(`${phase} failed`);
		const clicked = vi.fn();
		function Panel() {
			const [failed, setFailed] = useState(false);
			if (phase === 'update' && failed) throw cause;
			return createElement(
				'button',
				{
					type: 'button',
					onClick: () => {
						clicked();
						if (phase === 'event') throw cause;
						setFailed(true);
					}
				},
				'run'
			);
		}
		const uncaught: unknown[] = [];
		const listener = (event: Event) => {
			const errorEvent = event as ErrorEvent;
			uncaught.push(errorEvent.error);
			errorEvent.preventDefault();
		};
		window.addEventListener('error', listener);
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const directContainer = document.createElement('div');
		document.body.append(directContainer);
		const directRoot = reactDomClientMock.actualCreateRoot(directContainer);
		directRoot.render(createElement(Panel));
		await vi.waitFor(() => expect(directContainer.querySelector('button')).not.toBeNull());
		directContainer.querySelector('button')?.click();
		if (phase === 'update') await vi.waitFor(() => expect(uncaught).toHaveLength(1));
		else await vi.waitFor(() => expect(clicked).toHaveBeenCalledOnce());
		await Promise.resolve();
		const directOutput = {
			errors: [...uncaught],
			consoleCalls: consoleError.mock.calls.map((args) => [...args]),
			html: directContainer.innerHTML
		};
		uncaught.length = 0;
		clicked.mockClear();
		consoleError.mockClear();

		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const core = createMakoo();
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: reactAdapter, component: Panel })
		]);
		const badge = badgeOf(core);
		await vi.waitFor(() => expect(document.querySelector('#host button')).not.toBeNull());
		document.querySelector<HTMLButtonElement>('#host button')?.click();
		if (phase === 'update') await vi.waitFor(() => expect(uncaught).toHaveLength(1));
		else await vi.waitFor(() => expect(clicked).toHaveBeenCalledOnce());
		await Promise.resolve();
		const adapterOutput = {
			errors: [...uncaught],
			consoleCalls: consoleError.mock.calls.map((args) => [...args]),
			html: document.querySelector('#host > div')?.innerHTML ?? ''
		};

		expect(adapterOutput).toEqual(directOutput);
		expect(clicked).toHaveBeenCalledOnce();
		await vi.waitFor(() => expect(badge.status).toBe('mounted'), { interval: 1 });
		expect(badge.lastError).toBeUndefined();
		directRoot.unmount();
		badge.stop();
		await vi.waitFor(() => expect(badge.status).toBe('idle'), { interval: 1 });
		window.removeEventListener('error', listener);
	});

	it('matches direct React Error Boundary output and keeps caught errors out of Core', async () => {
		const cause = new Error('boundary caught');
		class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
			state = { failed: false };

			static getDerivedStateFromError() {
				return { failed: true };
			}

			render() {
				return this.state.failed ? createElement('p', null, 'caught') : this.props.children;
			}
		}
		function ThrowingPanel(): never {
			throw cause;
		}
		function Panel() {
			return createElement(Boundary, null, createElement(ThrowingPanel));
		}
		const uncaught: unknown[] = [];
		const listener = (event: Event) => {
			const errorEvent = event as ErrorEvent;
			uncaught.push(errorEvent.error);
			errorEvent.preventDefault();
		};
		window.addEventListener('error', listener);
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const directContainer = document.createElement('div');
		document.body.append(directContainer);
		const directRoot = reactDomClientMock.actualCreateRoot(directContainer);
		directRoot.render(createElement(Panel));
		await vi.waitFor(() => expect(directContainer.textContent).toBe('caught'));
		const directOutput = {
			errors: [...uncaught],
			consoleCalls: consoleError.mock.calls.map((args) => [...args]),
			html: directContainer.innerHTML
		};
		uncaught.length = 0;
		consoleError.mockClear();
		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const core = createMakoo();
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: reactAdapter, component: Panel })
		]);
		const badge = badgeOf(core);
		await vi.waitFor(() => expect(document.querySelector('#host')?.textContent).toBe('caught'));
		const adapterOutput = {
			errors: [...uncaught],
			consoleCalls: consoleError.mock.calls.map((args) => [...args]),
			html: document.querySelector('#host > div')?.innerHTML ?? ''
		};

		expect(adapterOutput).toEqual(directOutput);
		await vi.waitFor(() => expect(badge.status).toBe('mounted'), { interval: 1 });
		expect(badge.lastError).toBeUndefined();
		directRoot.unmount();
		badge.stop();
		await vi.waitFor(() => expect(badge.status).toBe('idle'), { interval: 1 });
		window.removeEventListener('error', listener);
	});

	it('keeps the first React unmount error in Core and reports later errors live', async () => {
		const first = new Error('layout cleanup failed');
		const second = new Error('effect cleanup failed');
		const reportErrorSpy = vi.fn();
		vi.stubGlobal('reportError', reportErrorSpy);
		let committed = false;
		function Panel() {
			useLayoutEffect(
				() => () => {
					throw first;
				},
				[]
			);
			useEffect(() => {
				committed = true;
				return () => {
					throw second;
				};
			}, []);
			return createElement('p', null, 'panel');
		}
		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const core = createMakoo();
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: reactAdapter, component: Panel })
		]);
		const badge = badgeOf(core);
		await vi.waitFor(() => expect(committed).toBe(true));

		badge.stop();

		await vi.waitFor(() => expect(badge.status).toBe('failed'), { interval: 1 });
		expect(badge.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		expect(badge.lastError?.errors?.[0]).toMatchObject({
			code: 'MAKOO_UNMOUNT_FAILED',
			cause: first
		});
		expect(badge.lastError?.errors?.[0]).not.toHaveProperty('errors');
		await vi.waitFor(() => expect(reportErrorSpy).toHaveBeenCalledOnce());
		expect(reportErrorSpy).toHaveBeenCalledWith(second);
		expect(document.querySelector('#host')?.textContent).toBe('');
		badge.start();
		await vi.waitFor(() => expect(badge.status).toBe('waiting'), { interval: 1 });
		badge.remove();
	});

	it('uses reportError for live React root errors without dispatching a window event', async () => {
		const cause = new Error('render failed');
		const reportErrorSpy = vi.fn();
		vi.stubGlobal('reportError', reportErrorSpy);
		const eventListener = vi.fn();
		window.addEventListener('error', eventListener);
		function Panel() {
			const [failed, setFailed] = useState(false);
			if (failed) throw cause;
			return createElement(
				'button',
				{ type: 'button', onClick: () => setFailed(true) },
				'fail'
			);
		}
		reactDomClientMock.createRoot.mockImplementation((container, options) =>
			reactDomClientMock.actualCreateRoot(container, options)
		);
		const core = createMakoo();
		core.apply([
			inject({ name: 'badge', injectAt: '#host', adapter: reactAdapter, component: Panel })
		]);
		const badge = badgeOf(core);
		await vi.waitFor(() => expect(badge.status).toBe('mounted'), { interval: 1 });

		document.querySelector<HTMLButtonElement>('#host button')?.click();
		await vi.waitFor(() => expect(reportErrorSpy).toHaveBeenCalledWith(cause));

		expect(eventListener).not.toHaveBeenCalled();
		expect(badge.status).toBe('mounted');
		window.removeEventListener('error', eventListener);
		badge.stop();
	});
});
