import { afterEach, describe, expect, it, vi } from 'vitest';
import { coreErrors, type MakooError } from '../../src';
import {
	type BaseInjection,
	createInjection,
	createOperationContext,
	type InjectionContext,
	type InjectionHost,
	type InjectionKind,
	type MountTarget,
	type SetupContext
} from '../../src/runtime/injection';
import { createDomObserver } from '../../src/runtime/observer';

const declaration = { adapter: {}, component: 'Panel' };

function createHarness() {
	const ops = createOperationContext(
		() => {},
		() => {}
	);
	const diagnostics: { error: MakooError; name?: string; child?: string }[] = [];
	const mounts: MountTarget[] = [];
	const host: InjectionHost = {
		defer: ops.defer,
		dirty: ops.dirty,
		operation: ops.operation,
		removed: ops.removed,
		track: ops.track,
		assertOpen: () => {},
		diagnostic: (error, name, child) => diagnostics.push({ error, name, child }),
		getLocks: () => ({ isLocked: () => false, lock: () => {} }),
		mount: (target) => mounts.push(target),
		observer: createDomObserver(ops.operation)
	};
	const spawn = <Injection extends BaseInjection>(
		create: InjectionKind<unknown, Injection>['create'],
		active: 'mounted' | 'collecting' = 'mounted'
	) =>
		createInjection<Injection, unknown>(
			undefined,
			{ kind: 'test', active, resolve: (d) => d, create },
			'group',
			host
		);
	return { diagnostics, mounts, spawn };
}

/** A minimal Each-like kind: one bound unit per matched `.t` element. */
function eachKind(onChild?: (child: BaseInjection & { stop(): void }) => void) {
	const children: (BaseInjection & { stop(): void })[] = [];
	const create = (_resolved: unknown, injectionContext: InjectionContext) => ({
		expose: {
			get children() {
				return [...children];
			}
		},
		setup(setupContext: SetupContext) {
			setupContext.match('all', '.t', () => {
				const node = injectionContext.stateNode({
					name: `group#${children.length}`,
					active: 'mounted',
					waiting: 'idle'
				});
				const child = node.flatten({ kind: 'child', name: node.name, stop: node.stop });
				children.push(child as never);
				node.bind(child);
				setupContext.mount(declaration);
				onChild?.(child as never);
			});
		}
	});
	return create;
}

describe('state node', () => {
	afterEach(() => {
		document.body.innerHTML = '';
		vi.restoreAllMocks();
	});

	it('rejects setup capabilities used outside a synchronous setup', () => {
		const { spawn } = createHarness();
		let captured: SetupContext | undefined;
		let bind: (() => void) | undefined;
		let launch: (() => void) | undefined;
		const injection = spawn((_r, injectionContext) => {
			const node = injectionContext.stateNode({ name: 'inner', active: 'bound' });
			bind = () => node.bind({});
			launch = () =>
				node.launch(
					() => {},
					(cause) => cause as MakooError
				);
			return {
				expose: {},
				setup(setupContext) {
					captured = setupContext;
				}
			};
		});
		injection.start();
		const context = captured as SetupContext;

		const outside = (call: string) =>
			expect.objectContaining({ code: 'MAKOO_CALL_OUTSIDE_SETUP', details: { call } });
		expect(() => context.match('all', '.t', () => {})).toThrow(outside('match'));
		expect(() => context.onCleanup(() => {})).toThrow(outside('onCleanup'));
		expect(() => context.mount(declaration)).toThrow(outside('mount'));
		expect(bind).toThrow(outside('bind'));
		expect(launch).toThrow(outside('launch'));
	});

	it("rejects a state node used during another injection's setup", () => {
		const { spawn } = createHarness();
		document.body.innerHTML = '<div class="t"></div>';
		let bindA: (() => void) | undefined;
		let launchA: (() => void) | undefined;
		spawn((_r, injectionContext) => {
			const node = injectionContext.stateNode({ name: 'inner', active: 'bound' });
			bindA = () => node.bind({});
			launchA = () =>
				node.launch(
					() => {},
					(cause) => cause as MakooError
				);
			return { expose: {}, setup() {} };
		});
		const thrown: unknown[] = [];
		const b = spawn(() => ({
			expose: {},
			setup(setupContext) {
				setupContext.match('all', '.t', () => {
					for (const call of [bindA, launchA]) {
						try {
							call?.();
						} catch (error) {
							thrown.push(error);
						}
					}
				});
			}
		}));
		b.start();
		expect(thrown).toEqual([
			expect.objectContaining({
				code: 'MAKOO_CALL_OUTSIDE_SETUP',
				details: { call: 'bind' }
			}),
			expect.objectContaining({
				code: 'MAKOO_CALL_OUTSIDE_SETUP',
				details: { call: 'launch' }
			})
		]);
	});

	it('rejects mount and bind in a setup that has no appearance', async () => {
		const { spawn } = createHarness();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const mountInjection = spawn(() => ({
			expose: {},
			setup: (setupContext) => setupContext.mount(declaration)
		}));
		mountInjection.start();
		await vi.waitFor(() => expect(mountInjection.status).toBe('failed'));
		expect(mountInjection.lastError).toMatchObject({
			code: 'MAKOO_CALL_OUTSIDE_MATCH',
			details: { call: 'mount' }
		});

		const bindInjection = spawn((_r, injectionContext) => {
			const node = injectionContext.stateNode({ name: 'child', active: 'mounted' });
			return {
				expose: {},
				setup: () => node.bind({})
			};
		});
		bindInjection.start();
		await vi.waitFor(() => expect(bindInjection.status).toBe('failed'));
		expect(bindInjection.lastError).toMatchObject({
			code: 'MAKOO_CALL_OUTSIDE_MATCH',
			details: { call: 'bind' }
		});
	});

	it('binds a unit to its appearance and hands its public object to mount', async () => {
		document.body.innerHTML = '<div class="t"></div><div class="t"></div>';
		const { mounts, spawn } = createHarness();
		const group = spawn(eachKind(), 'collecting') as BaseInjection & {
			readonly children: readonly (BaseInjection & { stop(): void })[];
		};
		group.start();

		const [first, second] = group.children;
		expect(group.children).toHaveLength(2);
		expect(mounts.map((target) => target.injection)).toEqual([first, second]);
		expect(mounts[0].appearance.element).toBe(document.querySelectorAll('.t')[0]);
		expect(first.status).toBe('mounted');

		first.stop();
		await vi.waitFor(() => expect(first.status).toBe('idle'));
		expect(first.status).toBe('idle');
		expect(second.status).toBe('mounted');
	});

	it('reads getters of the kind fields at access time', async () => {
		const { spawn } = createHarness();
		const group = spawn(eachKind(), 'collecting') as BaseInjection & {
			readonly children: readonly BaseInjection[];
		};
		group.start();
		expect(group.children).toEqual([]);

		document.body.innerHTML = '<div class="t"></div>';
		await vi.waitFor(() => expect(group.children).toHaveLength(1));
	});

	it('rejects binding the same unit twice', async () => {
		document.body.innerHTML = '<div class="t"></div>';
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { diagnostics, spawn } = createHarness();
		const group = spawn((_r, injectionContext) => {
			const node = injectionContext.stateNode({ name: 'once', active: 'mounted' });
			return {
				expose: {},
				setup(setupContext) {
					setupContext.match('all', '.t', () => {
						node.bind({});
						node.bind({});
					});
				}
			};
		}, 'collecting');
		group.start();

		await vi.waitFor(() => expect(diagnostics).toHaveLength(1));
		expect(diagnostics).toEqual([
			{
				error: expect.objectContaining({
					code: 'MAKOO_STATE_NODE_ALREADY_BOUND',
					details: { name: 'once' }
				}),
				name: 'group',
				child: 'once'
			}
		]);
	});

	it('reports an isolated bound unit that fails on its own, but not one ended by its parent', async () => {
		document.body.innerHTML = '<div class="t"></div>';
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { diagnostics, spawn } = createHarness();
		const thrown = coreErrors.createRecorded('MAKOO_MOUNT_FAILED', {
			details: { name: 'group#0' }
		});
		let failNext = true;
		const group = spawn(
			eachKind(() => {
				if (failNext) throw thrown;
			}),
			'collecting'
		) as BaseInjection & { readonly children: readonly BaseInjection[] };
		group.start();

		const [failed] = group.children;
		await vi.waitFor(() => expect(failed.status).toBe('failed'));
		expect(failed.status).toBe('failed');
		expect(failed.lastError).toBe(thrown);
		expect(diagnostics).toEqual([{ error: thrown, name: 'group', child: 'group#0' }]);
		expect(consoleError).toHaveBeenCalledWith(thrown);

		failNext = false;
		document.body.innerHTML = '<div class="t"></div>';
		await vi.waitFor(() => expect(group.children).toHaveLength(2));
		group.stop();
		await vi.waitFor(() => expect(group.children[1].status).toBe('idle'));
		expect(diagnostics).toHaveLength(1);
	});

	it('skips launch when the current scope has already ended', async () => {
		const { spawn } = createHarness();
		const round = vi.fn();
		const injection: BaseInjection = spawn((_r, injectionContext) => {
			const node = injectionContext.stateNode({ name: 'inner', active: 'bound' });
			return {
				expose: {},
				setup() {
					injection.stop();
					node.launch(round, (cause) => cause as MakooError);
				}
			};
		});
		injection.start();
		await vi.waitFor(() => expect(injection.status).toBe('idle'));
		expect(round).not.toHaveBeenCalled();
		expect(injection.status).toBe('idle');
	});

	it('rejects a setup context from another round even while a different setup is running', () => {
		const { spawn } = createHarness();
		let outerContext: SetupContext | undefined;
		let caught: unknown;
		const injection = spawn((_r, injectionContext) => {
			const node = injectionContext.stateNode({ name: 'inner', active: 'bound' });
			return {
				expose: {},
				setup(setupContext) {
					outerContext = setupContext;
					node.launch(
						() => {
							try {
								outerContext?.onCleanup(() => {});
							} catch (error) {
								caught = error;
							}
						},
						(cause) => cause as MakooError
					);
				}
			};
		});
		injection.start();
		expect(caught).toEqual(
			expect.objectContaining({
				code: 'MAKOO_CALL_OUTSIDE_SETUP',
				details: { call: 'onCleanup' }
			})
		);
	});
});
