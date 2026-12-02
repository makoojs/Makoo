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
		mount: MountAdapter['mount'],
		unmount: MountAdapter['unmount'] = () => {}
	): MountAdapter {
		return { name: 'plain', mount, unmount };
	}

	it('closes the instance before cleanup finishes and rejects later commands', () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const button = document.createElement('button');
		button.id = 'play';
		document.body.append(button);
		const unmount = vi.fn(() => {
			expect(() =>
				core.apply([
					listen({ name: 'later', listenAt: '#play', type: 'click', callback: vi.fn() })
				])
			).toThrow(expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' }));
			expect(() =>
				core.useAdapter({ name: 'other', mount: () => {}, unmount: () => {} })
			).toThrow(expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' }));
			expect(() => panel.start()).toThrow(
				expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
			);
		});
		const core = createMakoo();
		core.useAdapter(adapter(() => ({ mounted: true }), unmount));
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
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
		expect(unmount).toHaveBeenCalledOnce();
		expect(() => core.injection('panel')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
		);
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
		const unmount = vi.fn();
		const core = createMakoo();
		core.useAdapter(adapter(() => 'handle', unmount));
		core.apply([
			listen({
				name: 'waiting',
				listenAt: '#missing',
				type: 'click',
				callback: waiting,
				timeout: 50
			}),
			listen({ name: 'bound', listenAt: '#play', type: 'click', callback: bound }),
			inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })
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

	it('reports cleanup failures via instance-disposed and console.error and stays idempotent', () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const unmount = vi.fn(() => {
			throw new Error('unmount failed');
		});
		const core = createMakoo();
		core.useAdapter(adapter(() => 'handle', unmount));
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
		const panel = componentOf(core, 'panel');
		const notices: ObservationNotice[] = [];
		core.observe((notice) => notices.push(notice));
		expect(core.dispose()).toBeUndefined();
		expect(core.dispose()).toBeUndefined();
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

	it('preserves an earlier execution+cleanup failure across clean disposal', () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const core = createMakoo();
		core.useAdapter(
			adapter(({ container }) => {
				vi.spyOn(container, 'remove').mockImplementation(() => {
					throw new Error('remove failed');
				});
				throw new Error('mount failed');
			})
		);
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
		const panel = componentOf(core, 'panel');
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
		expect(notices.at(-1)).toEqual({ type: 'instance-disposed' });
		expect(panel.lastError).toBe(diagnostic);
	});

	it('continues disposing other injections when one cleanup fails', () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const unmountPanel = vi.fn(() => {
			throw new Error('unmount failed');
		});
		const unmountOther = vi.fn();
		const core = createMakoo();
		core.useAdapter({
			name: 'plain',
			mount: ({ component }) => component,
			unmount: (handle) => {
				if (handle === 'panel') unmountPanel();
				else unmountOther();
			}
		});
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: 'panel' }),
			inject({ name: 'other', injectAt: '#host', adapter: 'plain', component: 'other' })
		]);
		const panel = componentOf(core, 'panel');
		const notices: ObservationNotice[] = [];
		core.observe((notice) => notices.push(notice));
		core.dispose();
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

	it('runs all removals in one outermost operation before firing notices and subscribers', () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const order: string[] = [];
		const core = createMakoo();
		core.useAdapter({
			name: 'plain',
			mount: ({ component }) => component,
			unmount: (handle) => {
				order.push(`unmount:${String(handle)}`);
			}
		});
		core.apply([
			inject({ name: 'first', injectAt: '#host', adapter: 'plain', component: 'first' }),
			inject({ name: 'second', injectAt: '#host', adapter: 'plain', component: 'second' })
		]);
		componentOf(core, 'first').subscribe(() => order.push('sub:first'));
		componentOf(core, 'second').subscribe(() => order.push('sub:second'));
		core.observe((notice) =>
			order.push(notice.type === 'injection-removed' ? `removed:${notice.name}` : notice.type)
		);
		core.dispose();
		expect(order).toEqual([
			'unmount:first',
			'unmount:second',
			'removed:first',
			'removed:second',
			'sub:first',
			'sub:second',
			'instance-disposed'
		]);
	});

	it('delivers injection-removed before instance-disposed when dispose is called inside mount', () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const notices: string[] = [];
		const core = createMakoo();
		core.observe((notice) =>
			notices.push(
				notice.type === 'injection-removed' ? `removed:${notice.name}` : notice.type
			)
		);
		core.useAdapter(
			adapter(() => {
				core.dispose();
			})
		);
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
		expect(notices).toEqual(['removed:panel', 'instance-disposed']);
	});

	it('aggregates cleanup error thrown after reentrant dispose inside unmount', () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		const core = createMakoo();
		core.useAdapter({
			name: 'plain',
			mount: () => 'handle',
			unmount: () => {
				core.dispose();
				throw new Error('unmount boom');
			}
		});
		const notices: ObservationNotice[] = [];
		core.observe((notice) => notices.push(notice));
		core.apply([inject({ name: 'panel', injectAt: '#host', adapter: 'plain', component: {} })]);
		componentOf(core, 'panel').stop();
		expect(notices.map((notice) => notice.type)).toEqual([
			'injection-removed',
			'instance-disposed'
		]);
		expect(notices.at(-1)).toMatchObject({
			type: 'instance-disposed',
			error: expect.objectContaining({
				code: 'MAKOO_INSTANCE_CLEANUP_FAILED',
				errors: [
					expect.objectContaining({
						code: 'MAKOO_INJECTION_CLEANUP_FAILED',
						errors: [
							expect.objectContaining({
								code: 'MAKOO_UNMOUNT_FAILED',
								cause: expect.objectContaining({ message: 'unmount boom' })
							})
						]
					})
				]
			})
		});
	});

	it('leaves another core instance running', () => {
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
		first.dispose();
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
