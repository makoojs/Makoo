import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MountAdapter, ObservationNotice } from '../src';
import { createMakoo, inject, listen } from '../src';

describe('core instance', () => {
	beforeEach(() => {
		document.body.replaceChildren();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
		document.body.replaceChildren();
	});

	function adapter(
		mount: (params: Parameters<MountAdapter['mount']>[0]) => unknown = () => 'handle',
		unmount: MountAdapter['unmount'] = async () => {}
	): MountAdapter {
		return { mount: async (params) => mount(params), unmount };
	}

	describe('apply', () => {
		it('registers and starts a mixed batch, each pipeline keeping its own surface', async () => {
			const host = document.createElement('section');
			host.id = 'host';
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(host, play);
			const core = createMakoo();
			const plainAdapter = adapter();
			core.apply([
				inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} }),
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);

			const panel = core.injection('panel');
			if (panel.kind !== 'component') throw new Error('Expected component');
			await vi.waitFor(() => expect(panel.status).toBe('mounted'), { interval: 1 });
			const click = core.listener('click');
			expect(click.kind).toBe('listener');
			expect(click.name).toBe('click');
			expect(click.status).toBe('bound');
			expect(click.lastError).toBeUndefined();
		});

		it('starts the batch in declaration order across both pipelines', () => {
			const host = document.createElement('section');
			host.id = 'host';
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(host, play);
			const order: string[] = [];
			const originalAddEventListener = play.addEventListener.bind(play);
			vi.spyOn(play, 'addEventListener').mockImplementation((...args) => {
				order.push(`listen:${args[0]}`);
				return originalAddEventListener(...args);
			});
			const core = createMakoo();
			const plainAdapter = adapter(() => {
				order.push('mount');
			});
			core.apply([
				listen({ name: 'first', listenAt: '#play', type: 'click', callback: vi.fn() }),
				inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} }),
				listen({ name: 'last', listenAt: '#play', type: 'focus', callback: vi.fn() })
			]);
			expect(order).toEqual(['listen:click', 'mount', 'listen:focus']);
		});

		it('rejects the whole batch when a listener selector is invalid', () => {
			const host = document.createElement('section');
			host.id = 'host';
			document.body.append(host);
			const core = createMakoo();
			const plainAdapter = adapter();
			expect(() =>
				core.apply([
					inject({
						name: 'panel',
						injectAt: '#host',
						adapter: plainAdapter,
						component: {}
					}),
					listen({ name: 'click', listenAt: '[', type: 'click', callback: vi.fn() })
				])
			).toThrow(
				expect.objectContaining({
					code: 'MAKOO_DECLARATION_INVALID',
					message: expect.stringContaining('[')
				})
			);
			expect(() => core.injection('panel')).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
			expect(() => core.listener('click')).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
		});

		it('rejects duplicate names inside the batch and across pipelines', () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			const core = createMakoo();
			const plainAdapter = adapter();
			core.apply([
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			// existing listener vs new component of the same name
			expect(() =>
				core.apply([
					inject({
						name: 'click',
						injectAt: '#play',
						adapter: plainAdapter,
						component: {}
					})
				])
			).toThrow(expect.objectContaining({ code: 'MAKOO_INJECTION_NAME_CONFLICT' }));
			// batch-internal duplicate across pipelines
			expect(() =>
				core.apply([
					inject({
						name: 'dup',
						injectAt: '#play',
						adapter: plainAdapter,
						component: {}
					}),
					listen({ name: 'dup', listenAt: '#play', type: 'click', callback: vi.fn() })
				])
			).toThrow(expect.objectContaining({ code: 'MAKOO_INJECTION_NAME_CONFLICT' }));
			expect(() => core.injection('dup')).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
		});

		it('runs the batch as a single outermost operation: mid-apply subscribers see one merged notification', () => {
			const host = document.createElement('section');
			host.id = 'host';
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(host, play);
			const notified: string[] = [];
			const core = createMakoo();
			// The component's mount runs inside the batch operation and subscribes to a later listener.
			const plainAdapter = adapter(() => {
				core.listener('click').subscribe(() => {
					notified.push(core.listener('click').status);
				});
			});
			core.apply([
				inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} }),
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			expect(notified).toEqual(['bound']);
		});
	});

	describe('lookup', () => {
		it('returns the same object on repeated lookups', () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			const core = createMakoo();
			core.apply([
				listen({
					name: 'click',
					listenAt: '#play',
					type: 'click',
					callback: vi.fn()
				})
			]);
			const byName = core.listener('click');
			expect(core.listener('click')).toBe(byName);
		});

		it('returns a fresh object after removal and re-application', async () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			const core = createMakoo();
			const declaration = listen({
				name: 'click',
				listenAt: '#play',
				type: 'click',
				callback: vi.fn()
			});
			core.apply([declaration]);
			const previous = core.listener('click');
			previous.remove();
			await vi.waitFor(
				() =>
					expect(() => core.listener('click')).toThrow(
						expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
					),
				{ interval: 1 }
			);
			core.apply([declaration]);
			const replacement = core.listener('click');
			expect(replacement).not.toBe(previous);
			expect(core.listener('click')).toBe(replacement);
		});

		it('waits for a removed same-name injection to settle before mounting its replacement', async () => {
			const host = document.createElement('section');
			host.id = 'host';
			document.body.append(host);
			let resolveUnmount: () => void = () => {};
			const pendingUnmount = new Promise<void>((resolve) => {
				resolveUnmount = resolve;
			});
			const mount = vi.fn(() => 'handle');
			const plainAdapter = adapter(mount, () => pendingUnmount);
			const core = createMakoo();
			const declaration = inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {}
			});
			core.apply([declaration]);
			const previous = core.injection('panel');
			const oldContainer = host.querySelector('div');

			previous.remove();
			core.apply([declaration]);
			const replacement = core.injection('panel');
			expect(replacement.status).toBe('idle');
			expect(mount).toHaveBeenCalledOnce();
			expect(host.querySelectorAll('div')).toHaveLength(1);
			expect(host.querySelector('div')).toBe(oldContainer);

			resolveUnmount();
			await vi.waitFor(() => expect(replacement.status).toBe('mounted'), { interval: 1 });
			expect(mount).toHaveBeenCalledTimes(2);
			expect(host.querySelectorAll('div')).toHaveLength(1);
			expect(host.querySelector('div')).not.toBe(oldContainer);
			replacement.stop();
			await vi.waitFor(() => expect(replacement.status).toBe('idle'), { interval: 1 });
		});

		it('waits for every removed same-name generation before starting', async () => {
			const host = document.createElement('section');
			host.id = 'host';
			document.body.append(host);
			let resolveUnmount: () => void = () => {};
			const pendingUnmount = new Promise<void>((resolve) => {
				resolveUnmount = resolve;
			});
			const mount = vi.fn(() => 'handle');
			const plainAdapter = adapter(mount, () => pendingUnmount);
			const core = createMakoo();
			const declaration = inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {}
			});
			core.apply([declaration]);
			const a1 = core.injection('panel');
			const a1Container = host.querySelector('div');

			a1.remove();
			core.apply([declaration]);
			const a2 = core.injection('panel');
			a2.remove();
			core.apply([declaration]);
			const a3 = core.injection('panel');
			expect(a3.status).toBe('idle');
			expect(mount).toHaveBeenCalledOnce();
			expect(host.querySelectorAll('div')).toHaveLength(1);
			expect(host.querySelector('div')).toBe(a1Container);

			resolveUnmount();
			await vi.waitFor(() => expect(a3.status).toBe('mounted'), { interval: 1 });
			expect(mount).toHaveBeenCalledTimes(2);
			expect(host.querySelectorAll('div')).toHaveLength(1);
			expect(host.querySelector('div')).not.toBe(a1Container);
			a3.stop();
			await vi.waitFor(() => expect(a3.status).toBe('idle'), { interval: 1 });
		});

		it('defers a manual start on a waiting replacement until the old one finishes', async () => {
			const host = document.createElement('section');
			host.id = 'host';
			document.body.append(host);
			let resolveUnmount: () => void = () => {};
			const pendingUnmount = new Promise<void>((resolve) => {
				resolveUnmount = resolve;
			});
			const mount = vi.fn(() => 'handle');
			const plainAdapter = adapter(mount, () => pendingUnmount);
			const core = createMakoo();
			const declaration = inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {}
			});
			core.apply([declaration]);
			const previous = core.injection('panel');

			previous.remove();
			core.apply([declaration]);
			const replacement = core.injection('panel');
			expect(replacement.status).toBe('idle');
			replacement.start();
			expect(replacement.status).toBe('idle');
			expect(mount).toHaveBeenCalledOnce();
			expect(host.querySelectorAll('div')).toHaveLength(1);

			resolveUnmount();
			await vi.waitFor(() => expect(replacement.status).toBe('mounted'), { interval: 1 });
			expect(mount).toHaveBeenCalledTimes(2);
			replacement.stop();
			await vi.waitFor(() => expect(replacement.status).toBe('idle'), { interval: 1 });
		});

		it('starts a same-name replacement after old unmount failure and skips the locked host', async () => {
			const host = document.createElement('section');
			host.id = 'host';
			document.body.append(host);
			let rejectUnmount: (cause: Error) => void = () => {};
			const pendingUnmount = new Promise<void>((_resolve, reject) => {
				rejectUnmount = reject;
			});
			const mount = vi.fn(() => 'handle');
			const plainAdapter = adapter(mount, () => pendingUnmount);
			const core = createMakoo();
			const declaration = inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {}
			});
			core.apply([declaration]);
			const previous = core.injection('panel');

			previous.remove();
			core.apply([declaration]);
			const replacement = core.injection('panel');
			expect(replacement.status).toBe('idle');
			expect(mount).toHaveBeenCalledOnce();

			rejectUnmount(new Error('unmount failed'));
			await vi.waitFor(() => expect(previous.status).toBe('failed'), { interval: 1 });
			await vi.waitFor(() => expect(replacement.status).toBe('waiting'), { interval: 1 });
			expect(mount).toHaveBeenCalledOnce();
			expect(host.querySelectorAll('div')).toHaveLength(0);
			replacement.stop();
			await vi.waitFor(() => expect(replacement.status).toBe('idle'), { interval: 1 });
		});

		it('cancels a waiting same-name start when the replacement is stopped', async () => {
			const host = document.createElement('section');
			host.id = 'host';
			document.body.append(host);
			let resolveUnmount: () => void = () => {};
			const pendingUnmount = new Promise<void>((resolve) => {
				resolveUnmount = resolve;
			});
			const mount = vi.fn(() => 'handle');
			const plainAdapter = adapter(mount, () => pendingUnmount);
			const core = createMakoo();
			const declaration = inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {}
			});
			core.apply([declaration]);
			const previous = core.injection('panel');

			previous.remove();
			core.apply([declaration]);
			const replacement = core.injection('panel');
			expect(replacement.status).toBe('idle');
			replacement.stop();
			expect(replacement.status).toBe('idle');

			resolveUnmount();
			await vi.waitFor(() => expect(previous.status).toBe('idle'), { interval: 1 });
			expect(replacement.status).toBe('idle');
			expect(mount).toHaveBeenCalledOnce();
			expect(host.querySelectorAll('div')).toHaveLength(0);
		});

		it('starts a same-name replacement immediately when the previous injection has settled', async () => {
			const host = document.createElement('section');
			host.id = 'host';
			document.body.append(host);
			const mount = vi.fn(() => 'handle');
			const plainAdapter = adapter(mount);
			const core = createMakoo();
			const declaration = inject({
				name: 'panel',
				injectAt: '#host',
				adapter: plainAdapter,
				component: {}
			});
			core.apply([declaration]);
			const previous = core.injection('panel');
			previous.stop();
			await vi.waitFor(() => expect(previous.status).toBe('idle'), { interval: 1 });
			previous.remove();
			core.apply([declaration]);
			const replacement = core.injection('panel');
			await vi.waitFor(() => expect(replacement.status).toBe('mounted'), { interval: 1 });
			expect(mount).toHaveBeenCalledTimes(2);
			expect(host.querySelectorAll('div')).toHaveLength(1);
			replacement.stop();
			await vi.waitFor(() => expect(replacement.status).toBe('idle'), { interval: 1 });
		});

		it('throws for wrong-kind lookups', () => {
			const host = document.createElement('section');
			host.id = 'host';
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(host, play);
			const core = createMakoo();
			const plainAdapter = adapter();
			core.apply([
				inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} }),
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			expect(() => core.listener('panel')).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
			expect(() => core.injection('click')).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
		});
	});

	describe('observe', () => {
		it('emits injection-removed when a listener is removed, even after a cleanup failure', async () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			const core = createMakoo();
			core.apply([
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			vi.spyOn(play, 'removeEventListener').mockImplementation(() => {
				throw new Error('unbind failed');
			});
			const notices: ObservationNotice[] = [];
			core.observe((notice) => notices.push(notice));
			const click = core.listener('click');

			click.remove();
			await vi.waitFor(() => expect(click.status).toBe('failed'), { interval: 1 });

			// remove() frees the name regardless of the cleanup result; the residue lock guards re-apply
			expect(notices).toEqual([
				{ type: 'injection-removed', name: 'click', injection: click }
			]);
			expect(click.status).toBe('failed');
			expect(click.lastError?.code).toBe('MAKOO_INJECTION_CLEANUP_FAILED');
			expect(() => core.listener('click')).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
		});

		it('emits diagnostic for a listener callback failure, tagged with the injection name', () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			const cause = new Error('business error');
			const core = createMakoo();
			core.apply([
				listen({
					name: 'click',
					listenAt: '#play',
					type: 'click',
					callback: () => {
						throw cause;
					}
				})
			]);
			const notices: ObservationNotice[] = [];
			core.observe((notice) => notices.push(notice));
			play.click();
			expect(notices).toEqual([
				{
					type: 'diagnostic',
					name: 'click',
					error: expect.objectContaining({
						code: 'MAKOO_LISTENER_CALLBACK_FAILED',
						cause
					})
				}
			]);
			expect(core.listener('click').status).toBe('bound');
		});

		it('emits instance-disposed after all removals, carrying an aggregate error on cleanup failure', async () => {
			const host = document.createElement('section');
			host.id = 'host';
			document.body.append(host);
			const core = createMakoo();
			const plainAdapter = adapter(
				() => 'handle',
				async () => {
					throw new Error('unmount failed');
				}
			);
			core.apply([
				inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} })
			]);
			const panel = core.injection('panel');
			const notices: ObservationNotice[] = [];
			core.observe((notice) => notices.push(notice));
			core.dispose();
			await vi.waitFor(() => expect(panel.status).toBe('failed'), { interval: 1 });
			await vi.waitFor(() => expect(notices.at(-1)?.type).toBe('instance-disposed'), {
				interval: 1
			});
			expect(notices.at(-1)).toMatchObject({
				type: 'instance-disposed',
				error: expect.objectContaining({ code: 'MAKOO_INSTANCE_CLEANUP_FAILED' })
			});
		});

		it('keeps observer failures contained and does not chain diagnostics', async () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			const core = createMakoo();
			core.apply([
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			const seen: string[] = [];
			const diagnostics: ObservationNotice[] = [];
			core.observe((notice) => {
				if (notice.type === 'injection-removed') {
					seen.push('first');
					throw new Error('observer boom');
				}
				if (notice.type === 'diagnostic') {
					seen.push('diagnostic');
					diagnostics.push(notice);
					throw new Error('diagnostic boom');
				}
			});
			core.observe((notice) => {
				if (notice.type === 'injection-removed') seen.push('second');
			});
			core.listener('click').remove();
			await vi.waitFor(() => expect(seen).toEqual(['first', 'diagnostic', 'second']), {
				interval: 1
			});
			expect(seen).toEqual(['first', 'diagnostic', 'second']);
			expect(diagnostics).toHaveLength(1);
			expect(diagnostics[0]).toMatchObject({
				type: 'diagnostic',
				error: expect.objectContaining({
					code: 'MAKOO_INSTANCE_OBSERVER_FAILED',
					cause: expect.objectContaining({ message: 'observer boom' })
				})
			});
			expect(console.error).toHaveBeenCalledWith(
				expect.objectContaining({
					cause: expect.objectContaining({ message: 'diagnostic boom' })
				})
			);
		});
	});

	describe('dispose', () => {
		it('emits removal notices in settlement order across all kinds', async () => {
			const host = document.createElement('section');
			host.id = 'host';
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(host, play);
			const core = createMakoo();
			const plainAdapter = adapter();
			core.apply([
				listen({ name: 'first', listenAt: '#play', type: 'click', callback: vi.fn() }),
				inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} }),
				listen({ name: 'last', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			const first = core.listener('first');
			const panel = core.injection('panel');
			const last = core.listener('last');
			const notices: ObservationNotice[] = [];
			core.observe((notice) => notices.push(notice));
			core.dispose();
			await vi.waitFor(
				() =>
					expect([first.status, panel.status, last.status]).toEqual([
						'idle',
						'idle',
						'idle'
					]),
				{ interval: 1 }
			);
			await vi.waitFor(() => expect(notices.at(-1)?.type).toBe('instance-disposed'), {
				interval: 1
			});
			expect(notices).toEqual([
				{ type: 'injection-removed', name: 'first', injection: first },
				{ type: 'injection-removed', name: 'last', injection: last },
				{ type: 'injection-removed', name: 'panel', injection: panel },
				{ type: 'instance-disposed' }
			]);
		});

		it('rejects later calls once disposed and stays idempotent', async () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			const core = createMakoo();
			core.apply([
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			const click = core.listener('click');
			expect(core.dispose()).toBeUndefined();
			expect(core.dispose()).toBeUndefined();
			await vi.waitFor(() => expect(click.status).toBe('idle'), { interval: 1 });
			expect(() => click.start()).toThrow(
				expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
			);
			expect(() =>
				core.apply([
					listen({ name: 'later', listenAt: '#play', type: 'click', callback: vi.fn() })
				])
			).toThrow(expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' }));
			expect(() => core.observe(() => {})).toThrow(
				expect.objectContaining({ code: 'MAKOO_INSTANCE_DISPOSED' })
			);
		});
	});

	describe('residue locks', () => {
		it('keeps residue locks inside their own instance', async () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			vi.spyOn(play, 'removeEventListener').mockImplementation(() => {
				throw new Error('unbind failed');
			});
			const first = createMakoo();
			const second = createMakoo();
			first.apply([
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			first.listener('click').stop();
			await vi.waitFor(() => expect(first.listener('click').status).toBe('failed'), {
				interval: 1
			});
			expect(first.listener('click').status).toBe('failed');
			// The locked element is skipped for this injection name — but only inside this instance.
			second.apply([
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			expect(second.listener('click').status).toBe('bound');
		});
	});

	describe('notifications', () => {
		it('delivers a final notification to subscribers of a removed listener', async () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			const core = createMakoo();
			core.apply([
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			const click = core.listener('click');
			const statuses: string[] = [];
			click.subscribe(() => statuses.push(click.status));
			click.remove();
			await vi.waitFor(() => expect(click.status).toBe('idle'), { interval: 1 });
			expect(statuses).toEqual(['stopping', 'idle']);
			expect(() => core.listener('click')).toThrow(
				expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
			);
		});

		it('delivers a final notification when removal consumes a settled failure', async () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			vi.spyOn(play, 'addEventListener').mockImplementation(() => {
				throw new Error('bind boom');
			});
			const core = createMakoo();
			core.apply([
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			const click = core.listener('click');
			await vi.waitFor(() => expect(click.status).toBe('failed'), { interval: 1 });
			expect(click.status).toBe('failed');
			const statuses: string[] = [];
			click.subscribe(() => statuses.push(click.status));
			click.remove();
			await vi.waitFor(() => expect(click.status).toBe('idle'), { interval: 1 });
			expect(statuses).toEqual(['idle']);
			expect(click.lastError).toBeDefined();
		});

		it('delivers notifications for injections dirtied mid-delivery by a later-registered injection', async () => {
			const first = document.createElement('button');
			first.id = 'first';
			const second = document.createElement('button');
			second.id = 'second';
			document.body.append(first, second);
			vi.spyOn(first, 'addEventListener').mockImplementation(() => {
				throw new Error('bind boom');
			});
			const core = createMakoo();
			core.apply([
				listen({ name: 'aaa', listenAt: '#first', type: 'click', callback: vi.fn() }),
				listen({ name: 'bbb', listenAt: '#second', type: 'click', callback: vi.fn() })
			]);
			const aaa = core.listener('aaa');
			const bbb = core.listener('bbb');
			await vi.waitFor(() => expect(aaa.status).toBe('failed'), { interval: 1 });
			expect(aaa.status).toBe('failed');
			expect(bbb.status).toBe('bound');
			const statuses: string[] = [];
			aaa.subscribe(() => statuses.push(aaa.status));
			bbb.subscribe(() => aaa.stop());
			bbb.stop();
			await vi.waitFor(() => expect(bbb.status).toBe('idle'), { interval: 1 });
			expect(statuses).toEqual(['idle']);
		});

		it('stop() is a no-op on a removed injection', async () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			const core = createMakoo();
			core.apply([
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			const click = core.listener('click');
			expect(click.status).toBe('bound');
			vi.spyOn(play, 'removeEventListener').mockImplementation(() => {
				throw new Error('unbind boom');
			});
			click.remove();
			await vi.waitFor(() => expect(click.status).toBe('failed'), { interval: 1 });
			expect(click.status).toBe('failed');
			click.stop();
			expect(click.status).toBe('failed');
		});

		it('notifies subscribers when stop() consumes a settled failure', async () => {
			const play = document.createElement('button');
			play.id = 'play';
			document.body.append(play);
			vi.spyOn(play, 'addEventListener').mockImplementation(() => {
				throw new Error('bind boom');
			});
			const core = createMakoo();
			core.apply([
				listen({ name: 'click', listenAt: '#play', type: 'click', callback: vi.fn() })
			]);
			const click = core.listener('click');
			await vi.waitFor(() => expect(click.status).toBe('failed'), { interval: 1 });
			expect(click.status).toBe('failed');
			const statuses: string[] = [];
			click.subscribe(() => statuses.push(click.status));
			click.stop();
			expect(statuses).toEqual(['idle']);
			expect(click.lastError).toBeDefined();
		});

		it('notifies in registration order when several listeners change in one delivery', async () => {
			const parent = document.createElement('div');
			const first = document.createElement('button');
			const second = document.createElement('button');
			first.className = 'host';
			second.className = 'host';
			parent.append(first, second);
			document.body.append(parent);
			const core = createMakoo();
			core.apply([
				listen({ name: 'one', listenAt: '.host', type: 'click', callback: vi.fn() }),
				listen({ name: 'two', listenAt: '.host', type: 'click', callback: vi.fn() })
			]);
			const order: string[] = [];
			const one = core.listener('one');
			const two = core.listener('two');
			one.subscribe(() => order.push(`one:${one.status}`));
			two.subscribe(() => order.push(`two:${two.status}`));
			parent.remove();
			await vi.waitFor(() => expect(order).toHaveLength(6), { interval: 1 });
			expect(order).toEqual([
				'one:waiting',
				'two:waiting',
				'one:stopping',
				'two:stopping',
				'one:failed',
				'two:failed'
			]);
		});
	});
});
