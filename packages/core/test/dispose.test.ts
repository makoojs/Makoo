import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentInjection, MountAdapter, ObservationNotice } from '../src';
import { createMakoo, inject, listen, MakooError } from '../src';

describe('core disposal', () => {
	beforeEach(() => {
		document.body.replaceChildren();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
		document.body.replaceChildren();
	});

	function componentOf(core: ReturnType<typeof createMakoo>, name: string): ComponentInjection {
		const found = core.injection(name);
		if (found.kind !== 'component') throw new Error(`Expected component "${name}"`);
		return found;
	}

	function adapter(
		mount: (params: Parameters<MountAdapter['mount']>[0]) => unknown,
		unmount: MountAdapter['unmount'] = async () => {}
	): MountAdapter {
		return { mount: async (params) => mount(params), unmount };
	}

	it('closes the instance before cleanup finishes and rejects later commands', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const button = document.createElement('button');
		button.id = 'play';
		document.body.append(button);
		const unmount = vi.fn(async () => {
			expect(() =>
				core.apply([
					listen({ name: 'later', listenAt: '#play', type: 'click', callback: vi.fn() })
				])
			).toThrow(expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' }));
			expect(() => panel.start()).toThrow(
				expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
			);
		});
		const core = createMakoo();
		const plainAdapter = adapter(() => ({ mounted: true }), unmount);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		expect(core.dispose()).toBeUndefined();
		expect(() => panel.start()).toThrow(
			expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
		);
		expect(() =>
			core.apply([
				listen({ name: 'later', listenAt: '#play', type: 'click', callback: vi.fn() })
			])
		).toThrow(expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' }));
		await vi.waitFor(() => expect(unmount).toHaveBeenCalledOnce(), { interval: 1 });
		expect(unmount).toHaveBeenCalledOnce();
		expect(() => core.injection('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
		);
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
	});

	it('stops waiting, bound, and mounted injections without reviving them', async () => {
		vi.useFakeTimers();
		const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
		const host = document.createElement('section');
		host.id = 'host';
		const play = document.createElement('button');
		play.id = 'play';
		document.body.append(host, play);
		const waiting = vi.fn();
		const bound = vi.fn();
		const unmount = vi.fn(async () => {});
		const core = createMakoo();
		const plainAdapter = adapter(() => 'handle', unmount);
		core.apply([
			listen({
				name: 'waiting',
				listenAt: '#missing',
				type: 'click',
				callback: waiting,
				timeout: 50
			}),
			listen({ name: 'bound', listenAt: '#play', type: 'click', callback: bound }),
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		play.click();
		expect(bound).toHaveBeenCalledOnce();
		core.dispose();
		const late = document.createElement('button');
		late.id = 'missing';
		document.body.append(late);
		await vi.advanceTimersByTimeAsync(50);
		late.click();
		play.click();
		expect(waiting).not.toHaveBeenCalled();
		expect(bound).toHaveBeenCalledOnce();
		expect(unmount).toHaveBeenCalledOnce();
		expect(disconnect).toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('reports cleanup failures via instance-disposed and console.error and stays idempotent', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const unmount = vi.fn(async () => {
			throw new Error('unmount failed');
		});
		const core = createMakoo();
		const plainAdapter = adapter(() => 'handle', unmount);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		const notices: ObservationNotice[] = [];
		core.observe((notice) => notices.push(notice));
		expect(core.dispose()).toBeUndefined();
		expect(core.dispose()).toBeUndefined();
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		await vi.waitFor(() => expect(notices.at(-1)?.type).toBe('instance-disposed'), {
			interval: 1
		});
		const disposedNotice = notices.at(-1);
		expect(disposedNotice).toMatchObject({
			type: 'instance-disposed',
			error: expect.objectContaining({
				code: 'MAKOO_INSTANCE_CLEANUP_FAILED',
				errors: [
					expect.objectContaining({
						code: 'MAKOO_INJECTION_CLEANUP_FAILED',
						errors: [
							expect.objectContaining({
								code: 'MAKOO_UNMOUNT_FAILED',
								cause: expect.objectContaining({ message: 'unmount failed' })
							})
						]
					})
				]
			})
		});
		expect(disposedNotice?.type === 'instance-disposed' && disposedNotice.error).toBeInstanceOf(
			MakooError
		);
		expect(console.error).toHaveBeenCalledWith(
			expect.objectContaining({ code: 'MAKOO_INSTANCE_CLEANUP_FAILED' })
		);
		expect(unmount).toHaveBeenCalledOnce();
		expect(() => core.injection('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
		);
		const diagnostic = panel.lastError;
		expect(diagnostic?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
		expect(() => panel.start()).toThrow(
			expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
		);
		core.dispose();
		expect(unmount).toHaveBeenCalledOnce();
		expect(panel.lastError).toBe(diagnostic);
	});

	it('preserves an earlier execution+cleanup failure across clean disposal', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const core = createMakoo();
		const plainAdapter = adapter(({ container }) => {
			vi.spyOn(container, 'remove').mockImplementation(() => {
				throw new Error('remove failed');
			});
			throw new Error('mount failed');
		});
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
		expect(panel.status).toBe('failed');
		const diagnostic = panel.lastError;
		expect(diagnostic).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [
				expect.objectContaining({
					code: 'MAKOO_MOUNT_FAILED',
					cause: expect.objectContaining({ message: 'mount failed' })
				}),
				expect.objectContaining({
					code: 'MAKOO_CONTAINER_REMOVE_FAILED',
					cause: expect.objectContaining({ message: 'remove failed' })
				})
			]
		});
		const notices: ObservationNotice[] = [];
		core.observe((notice) => notices.push(notice));
		core.dispose();
		await vi.waitFor(() => expect(notices.at(-1)?.type).toBe('instance-disposed'), {
			interval: 1
		});
		expect(notices.at(-1)).toEqual({ type: 'instance-disposed' });
		expect(panel.lastError).toBe(diagnostic);
	});

	it('continues disposing other injections when one cleanup fails', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const unmountPanel = vi.fn(async () => {
			throw new Error('unmount failed');
		});
		const unmountOther = vi.fn(async () => {});
		const core = createMakoo();
		const plainAdapter: MountAdapter = {
			mount: async ({ component }) => component,
			unmount: async (handle) => {
				if (handle === 'panel') await unmountPanel();
				else await unmountOther();
			}
		};
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: 'panel' }),
			inject({ name: 'other', injectAt: '#host', adapter: plainAdapter, component: 'other' })
		]);
		const panel = componentOf(core, 'panel');
		const other = componentOf(core, 'other');
		const notices: ObservationNotice[] = [];
		core.observe((notice) => notices.push(notice));
		core.dispose();
		await vi.waitFor(() => expect([panel.status, other.status]).toEqual(['failed', 'idle']), {
			interval: 1
		});
		await vi.waitFor(() => expect(notices.at(-1)?.type).toBe('instance-disposed'), {
			interval: 1
		});
		expect(notices.at(-1)).toMatchObject({
			type: 'instance-disposed',
			error: expect.objectContaining({
				code: 'MAKOO_INSTANCE_CLEANUP_FAILED',
				errors: [
					expect.objectContaining({
						errors: [
							expect.objectContaining({
								code: 'MAKOO_UNMOUNT_FAILED',
								cause: expect.objectContaining({ message: 'unmount failed' })
							})
						]
					})
				]
			})
		});
		expect(unmountPanel).toHaveBeenCalledOnce();
		expect(unmountOther).toHaveBeenCalledOnce();
		expect(() => core.injection('other')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
		);
		expect(panel.status).toBe('failed');
	});

	it('runs all removals in one operation and settles before final notices', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const order: string[] = [];
		const core = createMakoo();
		const plainAdapter: MountAdapter = {
			mount: async ({ component }) => component,
			unmount: async (handle) => {
				order.push(`unmount:${String(handle)}`);
			}
		};
		core.apply([
			inject({ name: 'first', injectAt: '#host', adapter: plainAdapter, component: 'first' }),
			inject({
				name: 'second',
				injectAt: '#host',
				adapter: plainAdapter,
				component: 'second'
			})
		]);
		const first = componentOf(core, 'first');
		const second = componentOf(core, 'second');
		first.subscribe(() => order.push(`sub:first:${first.status}`));
		second.subscribe(() => order.push(`sub:second:${second.status}`));
		core.observe((notice) =>
			order.push(notice.type === 'injection-removed' ? `removed:${notice.name}` : notice.type)
		);
		core.dispose();
		await vi.waitFor(() => expect([first.status, second.status]).toEqual(['idle', 'idle']), {
			interval: 1
		});
		expect(order).toEqual([
			'sub:first:stopping',
			'sub:second:stopping',
			'unmount:first',
			'unmount:second',
			'removed:first',
			'sub:first:idle',
			'removed:second',
			'sub:second:idle',
			'instance-disposed'
		]);
	});

	it('delivers diagnostics raised during teardown before instance-disposed', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const core = createMakoo();
		const plainAdapter = adapter(() => 'handle');
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		panel.subscribe(() => {
			throw new Error('subscriber failed');
		});
		const order: string[] = [];
		core.observe((notice) => {
			order.push(
				notice.type === 'diagnostic' ? `diagnostic:${notice.error.code}` : notice.type
			);
		});

		core.dispose();
		await vi.waitFor(() => expect(order).toContain('instance-disposed'), { interval: 1 });
		expect(order).toEqual([
			'diagnostic:MAKOO_STATE_SUBSCRIBER_FAILED',
			'injection-removed',
			'diagnostic:MAKOO_STATE_SUBSCRIBER_FAILED',
			'instance-disposed'
		]);
	});

	it('waits for a removed injection that is still unmounting before instance-disposed', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		let resolveUnmount: () => void = () => {};
		const pendingUnmount = new Promise<void>((resolve) => {
			resolveUnmount = resolve;
		});
		const mount = vi.fn(() => 'handle');
		const core = createMakoo();
		const plainAdapter = adapter(mount, () => pendingUnmount);
		const declaration = inject({
			name: 'panel',
			injectAt: '#host',
			adapter: plainAdapter,
			component: {}
		});
		core.apply([declaration]);
		const previous = componentOf(core, 'panel');
		previous.remove();
		core.apply([declaration]);
		const replacement = componentOf(core, 'panel');
		expect(replacement.status).toBe('idle');

		const notices: ObservationNotice[] = [];
		core.observe((notice) => {
			notices.push(notice);
		});
		core.dispose();
		expect(notices).toEqual([
			{ type: 'injection-removed', name: 'panel', injection: replacement }
		]);

		resolveUnmount();
		await vi.waitFor(() => expect(notices).toHaveLength(3), { interval: 1 });
		expect(notices).toEqual([
			{ type: 'injection-removed', name: 'panel', injection: replacement },
			{ type: 'injection-removed', name: 'panel', injection: previous },
			{ type: 'instance-disposed' }
		]);
		expect(mount).toHaveBeenCalledOnce();
	});

	it('waits for a pending mount and unmount before instance-disposed', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		let resolveMount: (handle: unknown) => void = () => {};
		let resolveUnmount = () => {};
		let unmountStarted = false;
		const mount = () =>
			new Promise((resolve) => {
				resolveMount = resolve;
			});
		const unmount = () =>
			new Promise<void>((resolve) => {
				unmountStarted = true;
				resolveUnmount = resolve;
			});
		const core = createMakoo();
		core.apply([
			inject({
				name: 'panel',
				injectAt: '#host',
				adapter: adapter(mount, unmount),
				component: {}
			})
		]);
		const notices: ObservationNotice[] = [];
		core.observe((notice) => notices.push(notice));

		core.dispose();
		expect(notices).toEqual([]);
		resolveMount('handle');
		await vi.waitFor(() => expect(unmountStarted).toBe(true), { interval: 1 });
		expect(notices).toEqual([]);
		resolveUnmount();

		await vi.waitFor(() => expect(notices.at(-1)?.type).toBe('instance-disposed'), {
			interval: 1
		});
		expect(notices.map((notice) => notice.type)).toEqual([
			'injection-removed',
			'instance-disposed'
		]);
	});

	it('aggregates the cleanup failure of an injection removed before dispose', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		let rejectUnmount: (cause: Error) => void = () => {};
		const pendingUnmount = new Promise<void>((_resolve, reject) => {
			rejectUnmount = reject;
		});
		const core = createMakoo();
		const plainAdapter = adapter(
			() => 'handle',
			() => pendingUnmount
		);
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		const notices: ObservationNotice[] = [];
		core.observe((notice) => {
			notices.push(notice);
		});

		panel.remove();
		core.dispose();
		expect(notices.some((notice) => notice.type === 'instance-disposed')).toBe(false);

		rejectUnmount(new Error('unmount failed'));
		await vi.waitFor(
			() => expect(notices.some((notice) => notice.type === 'instance-disposed')).toBe(true),
			{ interval: 1 }
		);
		expect(panel.status).toBe('failed');
		const disposedNotice = notices.at(-1);
		expect(disposedNotice).toMatchObject({
			type: 'instance-disposed',
			error: expect.objectContaining({
				code: 'MAKOO_INSTANCE_CLEANUP_FAILED'
			})
		});
		expect(
			disposedNotice?.type === 'instance-disposed' && disposedNotice.error?.errors
		).toContain(panel.lastError);
	});

	it('rejects dispose inside adapter.mount and allows top-level disposal', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const core = createMakoo();
		let caught: unknown;
		const plainAdapter = adapter(() => {
			try {
				core.dispose();
			} catch (error) {
				caught = error;
			}
			return 'handle';
		});
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		expect(caught).toMatchObject({
			code: 'MAKOO_CALL_INSIDE_SCOPE_CALLBACK',
			category: 'control',
			details: { call: 'dispose' }
		});
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(() => core.dispose()).not.toThrow();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
	});

	it('rejects dispose inside adapter.unmount and allows top-level disposal', async () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const core = createMakoo();
		let caught: unknown;
		const plainAdapter: MountAdapter = {
			mount: async () => 'handle',
			unmount: async () => {
				try {
					core.dispose();
				} catch (error) {
					caught = error;
				}
			}
		};
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
		]);
		const panel = componentOf(core, 'panel');
		await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
		expect(() => core.dispose()).not.toThrow();
		await vi.waitFor(() => expect(panel.status).toBe('idle'), { interval: 1 });
		expect(caught).toMatchObject({
			code: 'MAKOO_CALL_INSIDE_SCOPE_CALLBACK',
			category: 'control',
			details: { call: 'dispose' }
		});
		expect(() => core.dispose()).not.toThrow();
	});

	it('leaves another core instance running', async () => {
		const play = document.createElement('button');
		play.id = 'play';
		document.body.append(play);
		const firstCallback = vi.fn();
		const secondCallback = vi.fn();
		const first = createMakoo();
		const second = createMakoo();
		first.apply([
			listen({ name: 'play', listenAt: '#play', type: 'click', callback: firstCallback })
		]);
		second.apply([
			listen({ name: 'play', listenAt: '#play', type: 'click', callback: secondCallback })
		]);
		const firstPlay = first.listener('play');
		first.dispose();
		await vi.waitFor(() => expect(firstPlay.status).toBe('idle'), { interval: 1 });
		play.click();
		expect(firstCallback).not.toHaveBeenCalled();
		expect(secondCallback).toHaveBeenCalledOnce();
		expect(() => first.listener('play')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
		);
		expect(second.listener('play').status).toBe('bound');
		second.listener('play').remove();
	});
});
