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
	const scopeCallbacks = { depth: 0 };
	const removingInjections = new Set<BaseInjection>();
	const host: InjectionHost = {
		defer: ops.defer,
		dirty: ops.dirty,
		operation: ops.operation,
		track: ops.track,
		removal: {
			add: (injection) => {
				removingInjections.add(injection);
			},
			delete: (injection) => {
				removingInjections.delete(injection);
				ops.removed(injection);
			},
			has: (name) => [...removingInjections].some((injection) => injection.name === name)
		},
		assertOpen: () => {},
		scopeCallbacks,
		assertOutsideScopeCallback: (call) => {
			if (scopeCallbacks.depth > 0)
				throw coreErrors.createThrowable('MAKOO_CALL_INSIDE_SCOPE_CALLBACK', {
					details: { call }
				});
		},
		diagnostic: (error, name, child) => diagnostics.push({ error, name, child }),
		getLocks: () => ({ isLocked: () => false, lock: () => {} }),
		mount: async (target) => {
			mounts.push(target);
		},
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
			const target = setupContext.match('all', '.t');
			setupContext.forEach(target, () => {
				const node = injectionContext.stateNode({
					name: `group#${children.length}`,
					active: 'mounted',
					waiting: 'idle'
				});
				const child = node.flatten({ kind: 'child', name: node.name, stop: node.stop });
				children.push(child as never);
				node.bind(child);
				onChild?.(child as never);
			});
			setupContext.mount(target, declaration);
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
		let target!: ReturnType<SetupContext['match']>;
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
					target = setupContext.match('all', '.t');
				}
			};
		});
		injection.start();
		const context = captured as SetupContext;

		const outside = (call: string) =>
			expect.objectContaining({ code: 'MAKOO_CALL_OUTSIDE_SETUP', details: { call } });
		expect(() => context.match('all', '.t')).toThrow(outside('match'));
		expect(() => context.onCleanup(() => {})).toThrow(outside('onCleanup'));
		expect(() => context.forEach(target, () => {})).toThrow(outside('forEach'));
		expect(() => context.mount(target, declaration)).toThrow(outside('mount'));
		expect(bind).toThrow(outside('bind'));
		expect(launch).toThrow(outside('launch'));
	});

	it('rejects forEach for a target from another setup', () => {
		const { spawn } = createHarness();
		let target!: ReturnType<SetupContext['match']>;
		spawn(() => ({
			expose: {},
			setup(setupContext) {
				target = setupContext.match('all', '.t');
			}
		})).start();

		let caught: unknown;
		spawn(() => ({
			expose: {},
			setup(setupContext) {
				try {
					setupContext.forEach(target, () => {});
				} catch (error) {
					caught = error;
				}
			}
		})).start();

		expect(caught).toEqual(
			expect.objectContaining({
				code: 'MAKOO_CALL_OUTSIDE_SETUP',
				details: { call: 'forEach' }
			})
		);
	});

	it('rejects mount for a target from another setup', () => {
		const { spawn } = createHarness();
		let target!: ReturnType<SetupContext['match']>;
		spawn(() => ({
			expose: {},
			setup(setupContext) {
				target = setupContext.match('all', '.t');
			}
		})).start();

		let caught: unknown;
		spawn(() => ({
			expose: {},
			setup(setupContext) {
				try {
					setupContext.mount(target, declaration);
				} catch (error) {
					caught = error;
				}
			}
		})).start();

		expect(caught).toEqual(
			expect.objectContaining({
				code: 'MAKOO_CALL_OUTSIDE_SETUP',
				details: { call: 'mount' }
			})
		);
	});

	it.each([
		'forEach',
		'mount'
	] as const)('rejects %s for a target from its own appearance step', async (call) => {
		document.body.innerHTML = '<div class="t"></div>';
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const { diagnostics, spawn } = createHarness();
		let child!: Pick<BaseInjection, 'lastError' | 'status'>;
		const group = spawn((_r, injectionContext) => {
			const node = injectionContext.stateNode({ name: 'child', active: 'mounted' });
			child = node.flatten({ kind: 'child', name: node.name });
			return {
				expose: {},
				setup(setupContext) {
					const target = setupContext.match('all', '.t');
					setupContext.forEach(target, () => {
						node.bind(child);
						if (call === 'forEach') setupContext.forEach(target, () => {});
						else setupContext.mount(target, declaration);
					});
				}
			};
		}, 'collecting');
		group.start();

		await vi.waitFor(() => expect(child.status).toBe('failed'));
		expect(child.lastError).toMatchObject({
			code: 'MAKOO_CALL_OUTSIDE_SETUP',
			details: { call }
		});
		expect(diagnostics).toEqual([
			{
				error: expect.objectContaining({
					code: 'MAKOO_CALL_OUTSIDE_SETUP',
					details: { call }
				}),
				name: 'group',
				child: 'child'
			}
		]);
	});

	it('allows forEach registration on a nested match created inside forEach', async () => {
		const outerElement = document.createElement('div');
		outerElement.className = 'outer';
		const nestedElement = document.createElement('span');
		nestedElement.className = 'nested';
		outerElement.append(nestedElement);
		document.body.append(outerElement);
		const { spawn } = createHarness();
		const matched: Element[] = [];
		const injection = spawn(() => ({
			expose: {},
			setup(setupContext) {
				const target = setupContext.match('all', '.outer');
				setupContext.forEach(target, () => {
					const nestedTarget = setupContext.match('all', '.nested');
					setupContext.forEach(nestedTarget, (element) => matched.push(element));
				});
			}
		}));
		injection.start();

		await vi.waitFor(() => expect(matched).toEqual([nestedElement]));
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
				const target = setupContext.match('all', '.t');
				setupContext.forEach(target, () => {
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

	it('rejects binding in a setup that has no appearance', async () => {
		const { spawn } = createHarness();
		vi.spyOn(console, 'error').mockImplementation(() => {});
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
		await vi.waitFor(() => expect(first.status).toBe('mounted'));

		first.stop();
		await vi.waitFor(() => expect(first.status).toBe('idle'));
		expect(first.status).toBe('idle');
		await vi.waitFor(() => expect(second.status).toBe('mounted'));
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
					const target = setupContext.match('all', '.t');
					setupContext.forEach(target, () => {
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
