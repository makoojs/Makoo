import {
	type ComponentInjection,
	createMakoo,
	inject,
	type ListenerInjection,
	type ListenerView,
	type MakooError,
	type MakooRuntime
} from '@makoojs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	type App,
	createApp,
	defineComponent,
	h,
	nextTick,
	onBeforeUnmount,
	onErrorCaptured,
	onMounted,
	onUnmounted,
	onUpdated,
	ref
} from 'vue';
import { useAttachedListener } from '../src';
import { vueAdapter } from '../src/VueAdapter';
import { VuePlugin } from '../src/VuePlugin';
import { disposeAndWait } from './utils/disposeAndWait';

const nodeEnv = (globalThis as typeof globalThis & { process: { env: { NODE_ENV?: string } } })
	.process.env.NODE_ENV;

const listener = () => ({}) as ListenerInjection;

function createInjection(view: ListenerView): ComponentInjection {
	return {
		kind: 'component',
		name: 'panel',
		status: 'mounted',
		lastError: undefined,
		attachedListeners: { play: view },
		start: vi.fn(),
		stop: vi.fn(),
		remove: vi.fn(),
		subscribe: () => () => {}
	};
}

function createView(unsubscribe: () => void): ListenerView {
	return {
		status: 'waiting',
		lastError: undefined,
		subscribe: vi.fn(() => unsubscribe)
	};
}

const FailingChild = defineComponent({
	setup() {
		throw new Error('child setup failed');
	}
});

const SubscribingParent = defineComponent({
	setup() {
		const play = useAttachedListener('play');
		return () => h('div', [play.status.value, h(FailingChild)]);
	}
});

function listenForErrors() {
	const events: ErrorEvent[] = [];
	const listener = (event: Event) => {
		const errorEvent = event as ErrorEvent;
		events.push(errorEvent);
		errorEvent.preventDefault();
	};
	window.addEventListener('error', listener);
	return {
		events,
		stop() {
			window.removeEventListener('error', listener);
		}
	};
}

function collectErrorOutput(events: ErrorEvent[], consoleError: ReturnType<typeof vi.spyOn>) {
	return {
		events: events.map(({ message, error, cancelable, defaultPrevented }) => ({
			message,
			error,
			cancelable,
			defaultPrevented
		})),
		consoleCalls: consoleError.mock.calls.map((args: unknown[]) => [...args])
	};
}

describe('VueAdapter', () => {
	const cores: MakooRuntime[] = [];

	afterEach(async () => {
		await Promise.all(cores.splice(0).map(disposeAndWait));
		document.body.innerHTML = '';
		vi.restoreAllMocks();
		VuePlugin.clear();
	});

	it('rethrows a mount failure when cleanup has nothing to report', async () => {
		const cause = new TypeError('plugin install failed');
		VuePlugin.usePlugins({
			install() {
				throw cause;
			}
		});

		await expect(
			vueAdapter.mount({
				component: defineComponent({ render: () => h('div') }),
				props: undefined,
				container: document.createElement('div'),
				injection: createInjection(createView(() => {})),
				listener
			})
		).rejects.toBe(cause);
	});

	it('releases state subscriptions created before a mount fails', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const unsubscribe = vi.fn();
		const view = createView(unsubscribe);

		await expect(
			vueAdapter.mount({
				component: SubscribingParent,
				props: undefined,
				container: document.createElement('div'),
				injection: createInjection(view),
				listener
			})
		).rejects.toMatchObject({ message: 'child setup failed' });
		expect(view.subscribe).toHaveBeenCalledOnce();
		expect(unsubscribe).toHaveBeenCalledOnce();
	});

	it('reports subscription release failures after a failed mount', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const releaseCause = new Error('release failed');

		await expect(
			vueAdapter.mount({
				component: SubscribingParent,
				props: undefined,
				container: document.createElement('div'),
				injection: createInjection(
					createView(() => {
						throw releaseCause;
					})
				),
				listener
			})
		).rejects.toMatchObject({
			code: 'MAKOO_MOUNT_CLEANUP_FAILED',
			cause: expect.objectContaining({ message: 'child setup failed' }),
			errors: [releaseCause]
		});
	});

	it('rejects with an unmount failure unchanged', async () => {
		const cause = new Error('unmount failed');
		const app = {
			unmount() {
				throw cause;
			}
		} as unknown as App;

		await expect(vueAdapter.unmount(app)).rejects.toBe(cause);
	});

	it('routes later Vue errors to the plugin handler after a synchronous unmount failure', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		const syncError = new Error('synchronous unmount failed');
		const lateError = new Error('late Vue error');
		const handler = vi.fn();
		let mountedApp: App<Element> | undefined;
		VuePlugin.use({
			install(app) {
				mountedApp = app;
				app.config.errorHandler = handler;
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: vueAdapter,
				component: defineComponent({
					setup() {
						return () => h('p', 'panel');
					}
				})
			})
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		const app = mountedApp;
		if (!app) throw new Error('Expected the Vue plugin to receive an app');
		vi.spyOn(app, 'unmount').mockImplementationOnce(() => {
			throw syncError;
		});

		await expect(vueAdapter.unmount(app)).rejects.toBe(syncError);
		app.config.errorHandler?.(lateError, null, 'test');
		expect(handler).toHaveBeenCalledWith(lateError, null, 'test');
	});

	it('routes late Vue unmount errors to the plugin handler after stop', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		const lateError = new Error('late unmount error');
		const handler = vi.fn();
		VuePlugin.use({
			install(app) {
				app.config.errorHandler = handler;
			}
		});
		const Panel = defineComponent({
			setup() {
				onUnmounted(async () => {
					await Promise.resolve();
					throw lateError;
				});
				return () => h('p', 'panel');
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		panel.stop();

		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		await vi.waitFor(() =>
			expect(handler).toHaveBeenCalledWith(lateError, expect.anything(), expect.any(String))
		);
		expect(panel.status).toBe('idle');
		panel.remove();
	});

	it('reports a throwing Vue unmount as cleanup failure through core', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		document.body.innerHTML = '<section id="host"></section>';
		const cause = new Error('unmounted hook failed');
		const Panel = defineComponent({
			setup() {
				return () => h('p', 'panel');
			},
			beforeUnmount() {
				throw cause;
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED', cause })]
		});
		panel.start();
		await vi.waitFor(() => expect(panel.status).toBe('waiting'), { interval: 1 });
		panel.remove();
	});

	it.each([
		'setup',
		'mounted'
	] as const)('reports a %s lifecycle error to Core and permits a clean restart', async (phase) => {
		document.body.innerHTML = '<section id="host"></section>';
		const cause = new Error(`${phase} failed`);
		let shouldFail = true;
		const Panel = defineComponent({
			setup() {
				if (phase === 'setup' && shouldFail) throw cause;
				if (phase === 'mounted') {
					onMounted(() => {
						if (shouldFail) throw cause;
					});
				}
				return () => h('p', 'panel');
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError).toMatchObject({ code: 'MAKOO_MOUNT_FAILED', cause });
		expect(document.querySelector('#host')?.childElementCount).toBe(0);
		shouldFail = false;
		panel.start();
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		panel.remove();
	});

	it('keeps only the first Vue mount error in Core and sends later errors to the plugin handler', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		const first = new Error('first mount error');
		const second = new Error('second mount error');
		const handler = vi.fn();
		VuePlugin.use({
			install(app) {
				app.config.errorHandler = handler;
			}
		});
		const Child = (cause: Error) =>
			defineComponent({
				setup() {
					onMounted(() => {
						throw cause;
					});
					return () => h('span');
				}
			});
		const Panel = defineComponent({
			setup() {
				return () => h('div', [h(Child(first)), h(Child(second))]);
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError).toMatchObject({ code: 'MAKOO_MOUNT_FAILED', cause: first });
		expect((panel.lastError as MakooError).errors).toBeUndefined();
		expect(handler).toHaveBeenCalledOnce();
		expect(handler).toHaveBeenCalledWith(second, expect.anything(), expect.any(String));
		expect(handler).not.toHaveBeenCalledWith(first, expect.anything(), expect.any(String));
		expect(document.querySelector('#host')?.childElementCount).toBe(0);
		panel.remove();
	});

	it('keeps the first mount error and cleanup error while residue-locking the host', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		const first = new Error('first mount error');
		const second = new Error('second mount error');
		const cleanup = new Error('unmounted cleanup failed');
		const handler = vi.fn();
		VuePlugin.use({
			install(app) {
				app.config.errorHandler = handler;
			}
		});
		const Child = (cause: Error, cleanupError?: Error) =>
			defineComponent({
				setup() {
					onMounted(() => {
						throw cause;
					});
					if (cleanupError) {
						onBeforeUnmount(() => {
							throw cleanupError;
						});
					}
					return () => h('span');
				}
			});
		const Panel = defineComponent({
			setup() {
				return () => h('div', [h(Child(first, cleanup)), h(Child(second))]);
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		expect(panel.lastError?.errors?.[0]).toMatchObject({
			code: 'MAKOO_MOUNT_FAILED',
			cause: first
		});
		expect(panel.lastError?.errors?.[1]).toBe(cleanup);
		expect(handler).toHaveBeenCalledWith(second, expect.anything(), expect.any(String));
		expect(handler).not.toHaveBeenCalledWith(first, expect.anything(), expect.any(String));
		expect(document.querySelector('#host')?.childElementCount).toBe(0);
		panel.start();
		await vi.waitFor(() => expect(panel.status).toBe('waiting'), { interval: 1 });
		panel.remove();
	});

	it('residue-locks the host when app.mount() throws past the Vue error handler', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		const Panel = defineComponent({
			setup() {
				return () => h('p', { '1bad=': '' });
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		expect(panel.lastError?.errors?.[0]).toMatchObject({
			code: 'MAKOO_MOUNT_FAILED',
			cause: { name: 'InvalidCharacterError' }
		});
		expect(panel.lastError?.errors?.[1]).toMatchObject({
			code: 'MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED'
		});
		expect(document.querySelector('#host')?.childElementCount).toBe(0);
		panel.start();
		await vi.waitFor(() => expect(panel.status).toBe('waiting'), { interval: 1 });
		panel.remove();
	});

	it('keeps the first Vue unmount error in Core and sends later errors to the plugin handler', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		const first = new Error('first unmount error');
		const second = new Error('second unmount error');
		const handler = vi.fn();
		VuePlugin.use({
			install(app) {
				app.config.errorHandler = handler;
			}
		});
		const Panel = defineComponent({
			setup() {
				onBeforeUnmount(() => {
					throw first;
				});
				onBeforeUnmount(() => {
					throw second;
				});
				return () => h('p', 'panel');
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		expect(panel.lastError?.errors?.[0]).toMatchObject({
			code: 'MAKOO_UNMOUNT_FAILED',
			cause: first
		});
		expect(handler).toHaveBeenCalledOnce();
		expect(handler).toHaveBeenCalledWith(second, expect.anything(), expect.any(String));
		expect(handler).not.toHaveBeenCalledWith(first, expect.anything(), expect.any(String));
		expect(document.querySelector('#host')?.childElementCount).toBe(0);
		panel.start();
		await vi.waitFor(() => expect(panel.status).toBe('waiting'), { interval: 1 });
		panel.remove();
	});

	it.each([
		'mounted',
		'updated',
		'unmounted'
	] as const)('keeps the injection healthy when Vue onErrorCaptured stops a %s error', async (phase) => {
		document.body.innerHTML = '<section id="host"></section>';
		const cause = new Error(`${phase} error`);
		const capturedErrors: unknown[] = [];
		const Child = defineComponent({
			setup() {
				const changed = ref(false);
				if (phase === 'mounted')
					onMounted(() => {
						throw cause;
					});
				if (phase === 'updated')
					onUpdated(() => {
						if (changed.value) throw cause;
					});
				if (phase === 'unmounted')
					onUnmounted(() => {
						throw cause;
					});
				return () =>
					h(
						'button',
						{ onClick: () => (changed.value = true) },
						changed.value ? 'changed' : 'child'
					);
			}
		});
		const Panel = defineComponent({
			setup(_, { slots }) {
				onErrorCaptured((error) => {
					capturedErrors.push(error);
					if (error === cause) return false;
				});
				return () => h('div', [h(Child), slots.default?.()]);
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		if (phase === 'updated') {
			document.querySelector<HTMLButtonElement>('#host button')?.click();
			await nextTick();
		}
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(panel.lastError).toBeUndefined();
		if (phase === 'unmounted') {
			panel.stop();
			await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
			expect(panel.lastError).toBeUndefined();
		} else {
			panel.stop();
			await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		}
		expect(capturedErrors).toContain(cause);
		panel.remove();
	});

	it('routes live Vue errors only to an installed plugin error handler', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		const cause = new Error('updated hook failed');
		const handler = vi.fn();
		const updated = vi.fn();
		const clicked = vi.fn();
		const install = vi.fn((app: App) => {
			app.config.errorHandler = handler;
		});
		const reportErrorSpy = vi.fn();
		vi.stubGlobal('reportError', reportErrorSpy);
		VuePlugin.use({ install });
		const Panel = defineComponent({
			setup() {
				const changed = ref(false);
				onUpdated(() => {
					updated();
					if (changed.value) throw cause;
				});
				return () =>
					h(
						'button',
						{
							onClick: () => {
								clicked();
								changed.value = true;
							}
						},
						changed.value ? 'changed' : 'change'
					);
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		expect(install).toHaveBeenCalledOnce();
		expect(document.querySelector('#host button')).not.toBeNull();
		document.querySelector<HTMLButtonElement>('#host button')?.click();
		await nextTick();
		expect(clicked).toHaveBeenCalledOnce();
		expect(document.querySelector('#host button')?.textContent).toBe('changed');
		expect(updated).toHaveBeenCalledOnce();
		expect(handler).toHaveBeenCalledWith(cause, expect.anything(), expect.any(String));
		expect(reportErrorSpy).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(panel.lastError).toBeUndefined();
		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		panel.remove();
	});

	it('reports Vue update errors and lets another app finish its post-flush callbacks in development', async () => {
		if (nodeEnv !== 'development') return;
		document.body.innerHTML = '<section id="host"></section>';
		const cause = new Error('update render failed');
		const reportErrorSpy = vi.fn();
		vi.stubGlobal('reportError', reportErrorSpy);
		const clicked = vi.fn();
		const Panel = defineComponent({
			setup() {
				const changed = ref(false);
				return () => {
					if (changed.value) throw cause;
					return h(
						'button',
						{
							onClick: () => {
								clicked();
								changed.value = true;
							}
						},
						'change'
					);
				};
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');
		const secondUpdated = vi.fn();
		const Second = defineComponent({
			setup() {
				const count = ref(0);
				onUpdated(secondUpdated);
				return () => h('button', { onClick: () => count.value++ }, count.value);
			}
		});
		const secondHost = document.createElement('div');
		document.body.append(secondHost);
		const secondApp = createApp(Second);
		secondApp.mount(secondHost);

		document.querySelector<HTMLButtonElement>('#host button')?.click();
		secondHost.querySelector<HTMLButtonElement>('button')?.click();
		await nextTick();

		expect(clicked).toHaveBeenCalledOnce();
		expect(reportErrorSpy).toHaveBeenCalledWith(cause);
		expect(window.document.querySelector('#host > div')?.childElementCount).toBe(0);
		expect(window.document.querySelector('#host > div')?.textContent).toBe('');
		expect(secondUpdated).toHaveBeenCalledOnce();
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		secondApp.unmount();
		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		panel.remove();
	});

	it('matches direct Vue update-error output in production', async () => {
		if (nodeEnv !== 'production') return;
		const cause = new Error('updated hook failed');
		const Panel = defineComponent({
			setup() {
				const changed = ref(false);
				onUpdated(() => {
					if (changed.value) throw cause;
				});
				return () => h('button', { onClick: () => (changed.value = true) }, 'change');
			}
		});
		const events = listenForErrors();
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const directHost = document.createElement('div');
		document.body.append(directHost);
		const directApp = createApp(Panel);
		directApp.mount(directHost);
		directHost.querySelector<HTMLButtonElement>('button')?.click();
		await nextTick();
		const directOutput = collectErrorOutput(events.events, consoleError);
		events.events.length = 0;
		consoleError.mockClear();

		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');
		host.querySelector<HTMLButtonElement>('button')?.click();
		await nextTick();
		const adapterOutput = collectErrorOutput(events.events, consoleError);

		expect(adapterOutput).toEqual(directOutput);
		expect(host.querySelector('div')?.innerHTML).toBe(directHost.innerHTML);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(panel.lastError).toBeUndefined();
		directApp.unmount();
		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		panel.remove();
		events.stop();
	});

	it('matches direct Vue event-error output in production', async () => {
		if (nodeEnv !== 'production') return;
		const cause = new Error('event handler failed');
		const Panel = defineComponent({
			setup() {
				return () =>
					h(
						'button',
						{
							onClick: () => {
								throw cause;
							}
						},
						'throw'
					);
			}
		});
		const events = listenForErrors();
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const directHost = document.createElement('div');
		document.body.append(directHost);
		const directApp = createApp(Panel);
		directApp.mount(directHost);
		directHost.querySelector<HTMLButtonElement>('button')?.click();
		const directOutput = collectErrorOutput(events.events, consoleError);
		events.events.length = 0;
		consoleError.mockClear();

		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');
		host.querySelector<HTMLButtonElement>('button')?.click();
		const adapterOutput = collectErrorOutput(events.events, consoleError);

		expect(adapterOutput).toEqual(directOutput);
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(panel.lastError).toBeUndefined();
		directApp.unmount();
		panel.stop();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		panel.remove();
		events.stop();
	});

	it('uses reportError for live Vue event errors in development', async () => {
		if (nodeEnv !== 'development') return;
		const cause = new Error('event handler failed');
		const reportErrorSpy = vi.fn();
		vi.stubGlobal('reportError', reportErrorSpy);
		const eventListener = vi.fn();
		window.addEventListener('error', eventListener);
		const Panel = defineComponent({
			setup() {
				return () =>
					h(
						'button',
						{
							onClick: () => {
								throw cause;
							}
						},
						'throw'
					);
			}
		});
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: vueAdapter, component: Panel })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');

		host.querySelector<HTMLButtonElement>('button')?.click();

		expect(reportErrorSpy).toHaveBeenCalledWith(cause);
		expect(eventListener).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		window.removeEventListener('error', eventListener);
		panel.stop();
		panel.remove();
	});

	it('treats an app.use plugin error as a retryable mount failure', async () => {
		document.body.innerHTML = '<section id="host"></section>';
		const cause = new Error('plugin install failed');
		let shouldFail = true;
		VuePlugin.use({
			install() {
				if (shouldFail) throw cause;
			}
		});
		const core = createMakoo();
		cores.push(core);
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: vueAdapter,
				component: defineComponent({ render: () => h('p', 'panel') })
			})
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected a component injection');
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.lastError).toMatchObject({ code: 'MAKOO_MOUNT_FAILED', cause });
		shouldFail = false;
		panel.start();
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		panel.stop();
		panel.remove();
	});
});
