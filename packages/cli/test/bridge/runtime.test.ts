import type { MakooRuntime, MountAdapter } from '@makoojs/core';
import { createMakoo, inject, injectEach, listen } from '@makoojs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DevEndpoint, PageRuntimeRow } from '../../src/bridge/protocol';
import {
	closePageReporters,
	createDevframeReporter,
	instrument,
	type PageReporter
} from '../../src/bridge/runtime';

const endpoint: DevEndpoint = { host: '127.0.0.1', port: 19999, token: 'test-token' };

const fakeAdapter: MountAdapter = {
	mount: async () => ({}),
	unmount: async () => {}
};

function fakeReporter() {
	const submits: PageRuntimeRow[][] = [];
	const reporter: PageReporter = {
		submit: (rows) => {
			submits.push(rows);
		},
		close: vi.fn()
	};
	return { reporter, submits, last: () => submits.at(-1) };
}

function fakeClient() {
	const statusHandlers: ((status: string) => void)[] = [];
	const resolvers: (() => void)[] = [];
	const client = {
		status: 'connecting',
		calls: [] as PageRuntimeRow[][],
		events: {
			on: (_event: string, handler: (status: string) => void) => {
				statusHandlers.push(handler);
			}
		},
		call: vi.fn((_method: string, rows: PageRuntimeRow[]) => {
			client.calls.push(rows);
			return new Promise<void>((resolve) => resolvers.push(resolve));
		}),
		get handlerCount() {
			return statusHandlers.length;
		},
		close: vi.fn(),
		emit(status: string) {
			client.status = status;
			for (const handler of [...statusHandlers]) handler(status);
		},
		settle() {
			const pending = resolvers.splice(0);
			for (const resolve of pending) resolve();
		}
	};
	return client;
}

async function settled(): Promise<void> {
	for (let i = 0; i < 10; i++) await Promise.resolve();
}

afterEach(() => {
	document.body.innerHTML = '';
	closePageReporters();
});

describe('instrument', () => {
	it('submits a new empty row when a runtime opens', () => {
		const { reporter, submits } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);

		wrapped();

		expect(submits).toHaveLength(1);
		expect(submits[0]).toEqual([{ runtimeId: 1, injections: [], diagnostics: [] }]);
	});

	it('collects standalone listeners and components with attached listeners', async () => {
		const { reporter, last } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);
		const runtime = wrapped();
		document.body.innerHTML = '<div id="app"></div><button id="save"></button>';

		runtime.apply([
			listen({ name: 'save-click', listenAt: '#save', type: 'click', callback: () => {} }),
			inject({
				name: 'panel',
				injectAt: '#app',
				adapter: fakeAdapter,
				component: {},
				listeners: [
					listen({
						name: 'on-save',
						listenAt: '#save',
						type: 'click',
						callback: () => {}
					})
				]
			})
		]);

		await vi.waitFor(() => {
			expect(last()?.[0]?.injections).toEqual([
				expect.objectContaining({
					name: 'save-click',
					kind: 'standalone-listener',
					status: 'bound'
				}),
				expect.objectContaining({
					name: 'panel',
					kind: 'component',
					status: 'mounted',
					attachedListeners: [{ name: 'on-save', status: 'bound' }]
				})
			]);
		});
	});

	it('reports component-each children with their names', async () => {
		const { reporter, last } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);
		const runtime = wrapped();
		document.body.innerHTML = '<div class="card"></div><div class="card"></div>';

		runtime.apply([
			injectEach({ name: 'cards', injectAt: '.card', adapter: fakeAdapter, component: {} })
		]);

		const cards = runtime.injection('cards');
		if (cards.kind !== 'component-each') throw new Error('Expected a component-each');
		await vi.waitFor(() => expect(cards.children).toHaveLength(2), { interval: 1 });
		await vi.waitFor(
			() => expect(cards.children.every((child) => child.status === 'mounted')).toBe(true),
			{ interval: 1 }
		);
		await vi.waitFor(() => {
			expect(last()?.[0]?.injections).toEqual([
				expect.objectContaining({
					name: 'cards',
					kind: 'component-each',
					status: 'collecting',
					children: [
						{ name: 'cards#0', status: 'mounted' },
						{ name: 'cards#1', status: 'mounted' }
					]
				})
			]);
		});
	});

	it('keeps only the latest five diagnostics', async () => {
		const { reporter, last } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);
		const runtime = wrapped();

		runtime.apply([
			listen({ name: 'l', listenAt: '#missing', type: 'click', callback: () => {} })
		]);
		const handle = runtime.listener('l');
		for (let i = 0; i < 6; i++) {
			handle.subscribe(() => {
				throw new Error(`boom${i}`);
			});
		}
		runtime.listener('l').stop();

		await vi.waitFor(() => {
			expect(last()?.[0]?.diagnostics).toHaveLength(5);
		});
		const causes = last()?.[0]?.diagnostics.map(
			(diagnostic) => diagnostic.error.cause?.message
		);
		expect(causes).toEqual(['boom1', 'boom2', 'boom3', 'boom4', 'boom5']);
	});

	it('serializes lastError details, aggregate children, and cause chains', async () => {
		const { reporter, last } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);
		const runtime = wrapped();
		document.body.innerHTML = '<div id="app"></div>';
		const unmountCause = new Error('unmount exploded');
		const adapter: MountAdapter = {
			mount: async () => ({}),
			unmount: async () => {
				throw unmountCause;
			}
		};
		runtime.apply([inject({ name: 'panel', injectAt: '#app', adapter, component: {} })]);
		await vi.waitFor(() => {
			expect(last()?.[0]?.injections?.[0]?.status).toBe('mounted');
		});

		const panel = runtime.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected component');
		panel.stop();

		await vi.waitFor(() => {
			expect(last()?.[0]?.injections?.[0]?.lastError).toEqual({
				code: 'MAKOO_INJECTION_CLEANUP_FAILED',
				category: 'cleanup',
				name: 'MakooError',
				message: 'Cleanup failed for "panel"\nFailed to unmount "panel"',
				details: { name: 'panel' },
				errors: [
					{
						code: 'MAKOO_UNMOUNT_FAILED',
						category: 'cleanup',
						name: 'MakooError',
						message: 'Failed to unmount "panel"',
						details: { name: 'panel' },
						cause: { name: 'Error', message: 'unmount exploded' }
					}
				]
			});
		});
	});

	it('serializes a self-referencing cause chain with a circular placeholder instead of overflowing', async () => {
		const { reporter, last } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);
		const runtime = wrapped();
		document.body.innerHTML = '<div id="app"></div>';
		const cyclic = new Error('cyclic boom');
		cyclic.cause = cyclic;
		const adapter: MountAdapter = {
			mount: async () => {
				throw cyclic;
			},
			unmount: async () => {}
		};

		expect(() =>
			runtime.apply([inject({ name: 'panel', injectAt: '#app', adapter, component: {} })])
		).not.toThrow();

		await vi.waitFor(
			() => {
				const lastError = last()?.[0]?.injections?.[0]?.lastError;
				expect(lastError).toMatchObject({
					code: 'MAKOO_MOUNT_FAILED',
					cause: {
						message: 'cyclic boom',
						cause: { message: '[circular] cyclic boom' }
					}
				});
			},
			{ interval: 1 }
		);
	});

	it('serializes a self-containing AggregateError with a circular placeholder', async () => {
		const { reporter, last } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);
		const runtime = wrapped();
		document.body.innerHTML = '<div id="app"></div>';
		const cyclic = new AggregateError([], 'agg boom');
		cyclic.errors.push(cyclic);
		const adapter: MountAdapter = {
			mount: async () => {
				throw cyclic;
			},
			unmount: async () => {}
		};

		expect(() =>
			runtime.apply([inject({ name: 'panel', injectAt: '#app', adapter, component: {} })])
		).not.toThrow();

		await vi.waitFor(
			() => {
				const lastError = last()?.[0]?.injections?.[0]?.lastError;
				expect(lastError).toMatchObject({
					code: 'MAKOO_MOUNT_FAILED',
					cause: {
						message: 'agg boom',
						errors: [{ message: '[circular] agg boom' }]
					}
				});
			},
			{ interval: 1 }
		);
	});

	it('keeps submitting after a cyclic error is stored in lastError', async () => {
		const { reporter, last, submits } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);
		const runtime = wrapped();
		document.body.innerHTML = '<div id="app"></div>';
		const cyclic = new Error('cyclic boom');
		cyclic.cause = cyclic;
		let fail = true;
		const adapter: MountAdapter = {
			mount: async () => {
				if (fail) throw cyclic;
				return {};
			},
			unmount: async () => {}
		};
		runtime.apply([inject({ name: 'panel', injectAt: '#app', adapter, component: {} })]);
		await vi.waitFor(() => {
			expect(last()?.[0]?.injections?.[0]?.status).toBe('failed');
		});
		const before = submits.length;

		fail = false;
		runtime.injection('panel').start();

		expect(submits.length).toBeGreaterThan(before);
		await vi.waitFor(() => expect(last()?.[0]?.injections?.[0]?.status).toBe('mounted'), {
			interval: 1
		});
	});

	it('keeps the replacement row when a same-name injection is re-applied before the old one settles', async () => {
		const { reporter, last } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);
		const runtime = wrapped();
		document.body.innerHTML = '<div id="app"></div>';

		let resolveOldUnmount = () => {};
		let oldUnmountStarted = false;
		const oldAdapter: MountAdapter = {
			mount: async () => {
				return {};
			},
			unmount: () =>
				new Promise<void>((resolve) => {
					oldUnmountStarted = true;
					resolveOldUnmount = resolve;
				})
		};
		runtime.apply([
			inject({ name: 'panel', injectAt: '#app', adapter: oldAdapter, component: {} })
		]);
		await vi.waitFor(() => expect(last()?.[0]?.injections).toHaveLength(1));
		const previous = runtime.injection('panel');
		let previousRemoved = false;
		const unobserve = runtime.observe((notice) => {
			if (notice.type === 'injection-removed' && notice.injection === previous) {
				previousRemoved = true;
			}
		});

		previous.remove();
		runtime.apply([
			inject({ name: 'panel', injectAt: '#app', adapter: fakeAdapter, component: {} })
		]);
		await vi.waitFor(() => expect(oldUnmountStarted).toBe(true), { interval: 1 });
		resolveOldUnmount();
		await vi.waitFor(() => expect(previousRemoved).toBe(true), { interval: 1 });
		unobserve();

		const injections = last()?.[0]?.injections ?? [];
		expect(injections.map(({ name }) => name)).toEqual(['panel']);
		await vi.waitFor(() => expect(last()?.[0]?.injections[0]?.status).toBe('mounted'), {
			interval: 1
		});
	});

	it('drops removed injections and disposed runtimes', async () => {
		const { reporter, last } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);
		const runtime = wrapped();
		document.body.innerHTML = '<button id="save"></button>';

		runtime.apply([
			listen({ name: 'save-click', listenAt: '#save', type: 'click', callback: () => {} })
		]);
		await vi.waitFor(() => expect(last()?.[0]?.injections).toHaveLength(1));

		runtime.listener('save-click').remove();
		await vi.waitFor(() => expect(last()?.[0]?.injections).toEqual([]), { interval: 1 });

		runtime.dispose();
		await vi.waitFor(() => expect(last()).toEqual([]), { interval: 1 });
	});

	it('tracks multiple runtimes as separate rows', () => {
		const { reporter, last } = fakeReporter();
		const wrapped = instrument(createMakoo, endpoint, reporter);

		const first: MakooRuntime = wrapped();
		wrapped();
		first.apply([
			listen({ name: 'l', listenAt: '#missing', type: 'click', callback: () => {} })
		]);

		expect(last()).toEqual([
			{
				runtimeId: 1,
				injections: [expect.objectContaining({ name: 'l', kind: 'standalone-listener' })],
				diagnostics: []
			},
			{ runtimeId: 2, injections: [], diagnostics: [] }
		]);
	});
});

describe('createDevframeReporter', () => {
	it('sends the current table once the client reports connected', async () => {
		const client = fakeClient();
		const connect = vi.fn(async () => client);
		const reporter = createDevframeReporter(endpoint, {
			connect,
			reconnectDelayMs: 0
		});

		const rows: PageRuntimeRow[] = [{ runtimeId: 1, injections: [], diagnostics: [] }];
		reporter.submit(rows);
		expect(client.calls).toHaveLength(0);

		await vi.waitFor(() => expect(client.handlerCount).toBe(1));
		client.emit('connected');

		await vi.waitFor(() => expect(client.calls).toEqual([rows]));
		reporter.close();
	});

	it('sends only the newest table while a call is in flight', async () => {
		const client = fakeClient();
		const reporter = createDevframeReporter(endpoint, {
			connect: async () => client,
			reconnectDelayMs: 0
		});
		await vi.waitFor(() => expect(client.handlerCount).toBe(1));
		client.emit('connected');

		const oldest: PageRuntimeRow[] = [{ runtimeId: 1, injections: [], diagnostics: [] }];
		const middle: PageRuntimeRow[] = [{ runtimeId: 2, injections: [], diagnostics: [] }];
		const newest: PageRuntimeRow[] = [{ runtimeId: 3, injections: [], diagnostics: [] }];
		reporter.submit(oldest);
		await vi.waitFor(() => expect(client.calls).toHaveLength(1));

		reporter.submit(middle);
		reporter.submit(newest);
		client.settle();

		await vi.waitFor(() => expect(client.calls).toEqual([oldest, newest]));
		reporter.close();
	});

	it('discards the client on disconnect and resends the whole table after reconnecting', async () => {
		const first = fakeClient();
		const second = fakeClient();
		const connect = vi
			.fn<() => Promise<typeof first>>()
			.mockResolvedValueOnce(first)
			.mockResolvedValueOnce(second);
		const reporter = createDevframeReporter(endpoint, {
			connect,
			reconnectDelayMs: 0
		});
		await vi.waitFor(() => expect(first.handlerCount).toBe(1));
		first.emit('connected');

		const rows: PageRuntimeRow[] = [{ runtimeId: 1, injections: [], diagnostics: [] }];
		reporter.submit(rows);
		await vi.waitFor(() => expect(first.calls).toEqual([rows]));
		first.settle();

		first.emit('disconnected');
		expect(first.close).toHaveBeenCalledOnce();
		await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
		expect(second.calls).toHaveLength(0);

		second.emit('connected');
		await vi.waitFor(() => expect(second.calls).toEqual([rows]));
		reporter.close();
	});

	it('does not reconnect after close', async () => {
		const client = fakeClient();
		const connect = vi.fn(async () => client);
		const reporter = createDevframeReporter(endpoint, {
			connect,
			reconnectDelayMs: 0
		});
		await vi.waitFor(() => expect(connect).toHaveBeenCalledOnce());
		client.emit('connected');

		reporter.close();
		client.emit('disconnected');
		await settled();

		expect(connect).toHaveBeenCalledOnce();
		expect(client.close).toHaveBeenCalledOnce();
	});
});
