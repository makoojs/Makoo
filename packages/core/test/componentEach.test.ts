import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
	AdapterMountParams,
	ChildInjection,
	ComponentEachInjection,
	MakooRuntime,
	MountAdapter,
	ObservationNotice
} from '../src';
import { createMakoo, inject, injectEach, listen } from '../src';

describe('injectEach', () => {
	const handles: Array<{ remove(): unknown }> = [];
	beforeEach(() => {
		document.body.replaceChildren();
		vi.useFakeTimers();
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(async () => {
		for (const handle of handles.splice(0)) {
			try {
				await Promise.resolve(handle.remove());
			} catch {
				// Ignore cleanup errors during test teardown.
			}
		}
		await vi.advanceTimersByTimeAsync(0);
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		vi.useRealTimers();
		document.body.replaceChildren();
	});

	function adapter(
		mount: (params: AdapterMountParams) => unknown,
		unmount: MountAdapter['unmount'] = async () => {}
	): MountAdapter {
		return { mount: async (params) => mount(params), unmount };
	}

	function addBadge(id: string): HTMLElement {
		const el = document.createElement('span');
		el.className = 'badge';
		el.dataset.id = id;
		document.body.append(el);
		return el;
	}

	function eachInjection(core: MakooRuntime, name: string): ComponentEachInjection {
		const injection = core.injection(name);
		if (injection.kind !== 'component-each') {
			throw new Error(`expected component-each: ${name}`);
		}
		return injection;
	}

	it('declares without touching the DOM and omits listeners, reinject, and timeout', () => {
		const component = { id: 'Badge' };
		const props = { label: 'x' };
		const plainAdapter = adapter(() => 'h');
		vi.stubGlobal('document', undefined);
		const declaration = injectEach({
			name: 'badges',
			injectAt: '.badge',
			adapter: plainAdapter,
			component,
			props
		});
		vi.unstubAllGlobals();

		expect(declaration).toEqual({
			kind: 'component-each',
			name: 'badges',
			injectAt: '.badge',
			adapter: plainAdapter,
			component,
			props
		});
		expect('listeners' in declaration).toBe(false);
		expect('reinject' in declaration).toBe(false);
		expect('timeout' in declaration).toBe(false);
	});

	it('shares the top-level name space with inject and listen', () => {
		const core = createMakoo();
		const plainAdapter = adapter(() => 'h');
		core.apply([
			inject({ name: 'taken', injectAt: '#x', adapter: plainAdapter, component: {} })
		]);
		const taken = core.injection('taken');
		if (taken.kind !== 'component') throw new Error('Expected component');
		handles.push(taken);
		expect(() =>
			core.apply([
				injectEach({
					name: 'taken',
					injectAt: '.badge',
					adapter: plainAdapter,
					component: {}
				})
			])
		).toThrow(expect.objectContaining({ code: 'MAKOO_INJECTION_NAME_CONFLICT' }));
		expect(() =>
			core.apply([
				injectEach({
					name: 'also',
					injectAt: '.badge',
					adapter: plainAdapter,
					component: {}
				}),
				listen({ name: 'also', listenAt: '#x', type: 'click', callback() {} })
			])
		).toThrow(expect.objectContaining({ code: 'MAKOO_INJECTION_NAME_CONFLICT' }));
	});

	it('rejects an invalid selector at apply time without registering', () => {
		const core = createMakoo();
		const plainAdapter = adapter(({ container }: AdapterMountParams) => container);
		expect(() =>
			core.apply([
				injectEach({
					name: 'badges',
					injectAt: '[[[',
					adapter: plainAdapter,
					component: {}
				})
			])
		).toThrow(expect.objectContaining({ code: 'MAKOO_DECLARATION_INVALID' }));
		expect(() => core.injection('badges')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
	});

	it('auto-starts into collecting with zero matches and does not time out', async () => {
		const core = createMakoo();
		const mount = vi.fn(() => 'h');
		const plainAdapter = adapter(mount);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		expect(badges.kind).toBe('component-each');
		expect(badges.status).toBe('collecting');
		expect(badges.children).toEqual([]);
		expect('children' in core.injection('badges')).toBe(true);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(mount).not.toHaveBeenCalled();
		expect(badges.status).toBe('collecting');
		expect(badges.lastError).toBeUndefined();
	});

	it('mounts every current match in document order with shared props and idle status during mount', async () => {
		const first = addBadge('a');
		const second = addBadge('b');
		const props = { shared: true };
		const mounts: AdapterMountParams[] = [];
		const statusDuringMount: string[] = [];
		const core = createMakoo();
		const plainAdapter = adapter((params) => {
			mounts.push(params);
			statusDuringMount.push(params.injection.status);
			return params.container;
		});
		core.apply([
			injectEach({
				name: 'badges',
				injectAt: '.badge',
				adapter: plainAdapter,
				component: { id: 'Badge' },
				props
			})
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		await vi.waitFor(
			() => expect(badges.children.every((child) => child.status === 'mounted')).toBe(true),
			{ interval: 1 }
		);
		expect(badges.kind).toBe('component-each');
		expect(badges.status).toBe('collecting');
		expect(badges.children).toHaveLength(2);
		expect(mounts).toHaveLength(2);
		expect(statusDuringMount).toEqual(['idle', 'idle']);
		expect(mounts[0]?.container.parentElement).toBe(first);
		expect(mounts[1]?.container.parentElement).toBe(second);
		expect(mounts[0]?.props).toBe(props);
		expect(mounts[1]?.props).toBe(props);
		expect(mounts[0]?.injection).toBe(badges.children[0]);
		expect(mounts[1]?.injection).toBe(badges.children[1]);
		expect(badges.children[0]?.kind).toBe('component-child');
		expect(badges.children[1]?.kind).toBe('component-child');
		expect(badges.children[0]?.status).toBe('mounted');
		expect(badges.children[1]?.status).toBe('mounted');
	});

	it('keeps a Child idle and out of children while its mount is pending', async () => {
		addBadge('a');
		let resolveMount!: (handle: object) => void;
		const pendingMount = new Promise<object>((resolve) => {
			resolveMount = resolve;
		});
		let child: AdapterMountParams['injection'] | undefined;
		const core = createMakoo();
		const plainAdapter = adapter((params) => {
			child = params.injection;
			return pendingMount;
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);

		expect(child?.status).toBe('idle');
		expect(badges.children).toEqual([]);

		resolveMount({});
		await vi.waitFor(() => expect(badges.children).toEqual([child]), { interval: 1 });
		expect(child?.status).toBe('mounted');
	});

	it('keeps children in document order when a later mount resolves first', async () => {
		addBadge('a');
		addBadge('b');
		const resolveMounts: Array<(handle: object) => void> = [];
		const injections: AdapterMountParams['injection'][] = [];
		const core = createMakoo();
		const plainAdapter = adapter(
			(params) =>
				new Promise<object>((resolve) => {
					injections.push(params.injection);
					resolveMounts.push(resolve);
				})
		);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);

		resolveMounts[1]({});
		await vi.waitFor(() => expect(badges.children).toEqual([injections[1]]), { interval: 1 });
		resolveMounts[0]({});
		await vi.waitFor(() => expect(badges.children).toEqual(injections), { interval: 1 });
	});

	it('keeps the Each group stopping until a pending mount and unmount settle', async () => {
		addBadge('a');
		let resolveMount: (handle: unknown) => void = () => {};
		let resolveUnmount = () => {};
		let unmountStarted = false;
		let child: ChildInjection | undefined;
		const core = createMakoo();
		const plainAdapter = adapter(
			({ injection }) => {
				if (injection.kind !== 'component-child') throw new Error('Expected a Child');
				child = injection;
				return new Promise((resolve) => {
					resolveMount = resolve;
				});
			},
			() =>
				new Promise<void>((resolve) => {
					unmountStarted = true;
					resolveUnmount = resolve;
				})
		);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);

		badges.stop();
		expect(badges.status).toBe('stopping');
		expect(badges.children).toEqual([]);

		resolveMount('handle');
		await vi.waitFor(() => expect(unmountStarted).toBe(true), { interval: 1 });
		expect(badges.status).toBe('stopping');
		expect(child?.status).toBe('stopping');
		resolveUnmount();
		await vi.waitFor(() => expect(badges.status).toBe('idle'), { interval: 1 });
		expect(child?.status).toBe('idle');
	});

	it('rejects Child.stop inside its mount', async () => {
		addBadge('a');
		let caught: unknown;
		const core = createMakoo();
		const plainAdapter = adapter(({ injection }) => {
			if (injection.kind !== 'component-child') throw new Error('Expected a Child');
			try {
				injection.stop();
			} catch (error) {
				caught = error;
			}
			return 'handle';
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		await vi.waitFor(() => expect(badges.children[0]?.status).toBe('mounted'), { interval: 1 });

		expect(caught).toMatchObject({
			code: 'MAKOO_CALL_INSIDE_SCOPE_CALLBACK',
			category: 'control',
			details: { call: 'stop' }
		});
		expect(badges.children[0]?.status).toBe('mounted');
	});

	it('omits children on single-match component injections', () => {
		const host = document.createElement('section');
		host.id = 'host';
		document.body.append(host);
		addBadge('only');
		const core = createMakoo();
		const plainAdapter = adapter(() => 'h');
		core.apply([
			inject({ name: 'panel', injectAt: '#host', adapter: plainAdapter, component: {} }),
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const panel = core.injection('panel');
		if (panel.kind !== 'component') throw new Error('Expected component');
		handles.push(panel, eachInjection(core, 'badges'));
		expect(core.injection('panel').kind).toBe('component');
		expect('children' in core.injection('panel')).toBe(false);
		expect(core.injection('badges').kind).toBe('component-each');
		expect('children' in core.injection('badges')).toBe(true);
	});

	it('returns a shallow children snapshot that does not mutate when membership changes', async () => {
		addBadge('a');
		const core = createMakoo();
		const plainAdapter = adapter(({ container }: AdapterMountParams) => container);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		const firstSnapshot = badges.children;
		expect(firstSnapshot).toHaveLength(1);
		const child = firstSnapshot[0];
		addBadge('b');
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		expect(firstSnapshot).toHaveLength(1);
		expect(firstSnapshot[0]).toBe(child);
		expect(badges.children).not.toBe(firstSnapshot);
		expect(badges.children[0]).toBe(child);
	});

	it('drops a stopped child from later snapshots; stale stop stays idempotent', async () => {
		addBadge('a');
		addBadge('b');
		const core = createMakoo();
		const plainAdapter = adapter(({ container }: AdapterMountParams) => container);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		const [first, second] = badges.children;
		expect(badges.children).toHaveLength(2);
		if (!first || !second) throw new Error('expected two children');
		first.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(first.status).toBe('idle');
		expect(badges.children).toHaveLength(1);
		expect(badges.children[0]).toBe(second);
		expect(badges.status).toBe('collecting');
		first.stop();
		expect('start' in first).toBe(false);
		expect('remove' in first).toBe(false);
		expect(first.status).toBe('idle');
	});

	it('keeps a failed child in children until its element leaves, without a diagnostic or failing the group', async () => {
		const hostA = addBadge('a');
		addBadge('b');
		const notices: ObservationNotice[] = [];
		let failedChild: ChildInjection | undefined;
		const core = createMakoo();
		core.observe((notice) => notices.push(notice));
		const plainAdapter = adapter(({ container, injection }: AdapterMountParams) => {
			if (container.parentElement?.getAttribute('data-id') === 'a') {
				if (injection.kind === 'component-child') failedChild = injection;
				throw new Error('bad host');
			}
			return container;
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);

		await vi.waitFor(
			() =>
				expect(badges.children.map((child) => child.status)).toEqual(['mounted', 'failed']),
			{ interval: 1 }
		);
		expect(badges.children[1]).toBe(failedChild);
		expect(badges.status).toBe('collecting');
		expect(badges.lastError).toBeUndefined();
		expect(failedChild?.lastError).toMatchObject({ code: 'MAKOO_MOUNT_FAILED' });
		expect(notices).toEqual([]);
		await vi.waitFor(() => expect(document.querySelectorAll('.badge div')).toHaveLength(1), {
			interval: 1
		});

		failedChild?.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(badges.children).toHaveLength(2);

		hostA.remove();
		await vi.waitFor(
			() => expect(badges.children.map((child) => child.status)).toEqual(['mounted']),
			{
				interval: 1
			}
		);
		badges.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(badges.status).toBe('idle');
	});

	it('ends a detached child quietly as idle and mounts a fresh child when the element returns', async () => {
		const first = addBadge('a');
		addBadge('b');
		const notices: ObservationNotice[] = [];
		const core = createMakoo();
		core.observe((notice) => notices.push(notice));
		const plainAdapter = adapter(({ container }: AdapterMountParams) => container);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		const [childA, childB] = badges.children;
		if (!childA || !childB) throw new Error('expected two children');

		first.remove();
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		expect(badges.children[0]).toBe(childB);
		expect(childA.status).toBe('idle');
		expect(childA.lastError).toBeUndefined();
		expect(badges.status).toBe('collecting');
		expect(badges.lastError).toBeUndefined();
		expect(notices).toEqual([]);

		document.body.append(first);
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		const returned = badges.children[1];
		expect(returned).not.toBe(childA);
		await vi.waitFor(() => expect(returned?.status).toBe('mounted'), { interval: 1 });
	});

	it('mounts a fresh child when a previously failed element leaves and returns', async () => {
		const host = addBadge('a');
		let shouldFail = true;
		const core = createMakoo();
		const plainAdapter = adapter(({ container }: AdapterMountParams) => {
			if (shouldFail) throw new Error('transient');
			return container;
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		expect(badges.children).toHaveLength(0);

		host.remove();
		await vi.advanceTimersByTimeAsync(0);
		shouldFail = false;
		document.body.append(host);
		await vi.advanceTimersByTimeAsync(0);
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		expect(badges.children[0]?.status).toBe('mounted');
	});

	it('does not remount a stopped child until the group restarts, even after leaving and returning', async () => {
		const host = addBadge('a');
		const core = createMakoo();
		const mount = vi.fn(({ container }: AdapterMountParams) => container);
		const plainAdapter = adapter(mount);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		const stopped = badges.children[0];
		if (!stopped) throw new Error('expected a child');

		stopped.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(badges.children).toHaveLength(0);
		expect(host.querySelector('div')).toBeNull();
		expect(mount).toHaveBeenCalledOnce();

		host.remove();
		await vi.advanceTimersByTimeAsync(0);
		document.body.append(host);
		await vi.advanceTimersByTimeAsync(0);
		expect(badges.children).toHaveLength(0);
		expect(mount).toHaveBeenCalledOnce();

		badges.stop();
		await vi.advanceTimersByTimeAsync(0);
		badges.start();
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		expect(mount).toHaveBeenCalledTimes(2);
	});

	it('locks an element on standalone child cleanup failure and skips it on later restarts', async () => {
		const hostA = addBadge('a');
		addBadge('b');
		const notices: ObservationNotice[] = [];
		const mount = vi.fn(({ container }: AdapterMountParams) => container);
		const core = createMakoo();
		core.observe((notice) => notices.push(notice));
		const plainAdapter = adapter(mount, async (handle) => {
			const container = handle as HTMLElement;
			if (container.parentElement === hostA) throw new Error('unmount boom');
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		const [childA, childB] = badges.children;
		if (!childA || !childB) throw new Error('expected two children');

		childA.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(childA.status).toBe('failed');
		expect(childA.lastError).toMatchObject({ code: 'MAKOO_INJECTION_CLEANUP_FAILED' });
		expect(badges.status).toBe('collecting');
		expect(badges.lastError).toBeUndefined();
		expect(badges.children).toEqual([childB, childA]);
		expect(notices).toEqual([]);

		mount.mockClear();
		badges.stop();
		await vi.advanceTimersByTimeAsync(0);
		badges.start();
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		expect(mount).toHaveBeenCalledOnce();
		expect(mount.mock.calls[0]?.[0].container.parentElement?.getAttribute('data-id')).toBe('b');
	});

	it('aggregates multiple child cleanup failures into group lastError on group stop and locks them', async () => {
		const hostA = addBadge('a');
		const hostB = addBadge('b');
		addBadge('c');
		const notices: ObservationNotice[] = [];
		const mount = vi.fn(({ container }: AdapterMountParams) => container);
		const core = createMakoo();
		core.observe((notice) => notices.push(notice));
		const plainAdapter = adapter(mount, async (handle) => {
			const container = handle as HTMLElement;
			if (container.parentElement === hostA) throw new Error('unmount A');
			if (container.parentElement === hostB) throw new Error('unmount B');
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(3), { interval: 1 });
		const [childA, childB] = badges.children;
		if (!childA || !childB) throw new Error('expected children');

		badges.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(badges.children).toEqual([]);
		expect(badges.status).toBe('failed');
		expect(badges.lastError).toMatchObject({
			code: 'MAKOO_INJECTION_CLEANUP_FAILED',
			errors: [
				expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED' }),
				expect.objectContaining({ code: 'MAKOO_UNMOUNT_FAILED' })
			]
		});
		expect(childA.status).toBe('failed');
		expect(childB.status).toBe('failed');
		expect(notices).toEqual([]);

		mount.mockClear();
		badges.start();
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		expect(mount).toHaveBeenCalledOnce();
		expect(mount.mock.calls[0]?.[0].container.parentElement?.getAttribute('data-id')).toBe('c');
	});

	it('locks an element and drops its child when detach triggers a child cleanup failure', async () => {
		const hostA = addBadge('a');
		addBadge('b');
		const notices: ObservationNotice[] = [];
		const mount = vi.fn(({ container }: AdapterMountParams) => container);
		const core = createMakoo();
		core.observe((notice) => notices.push(notice));
		const plainAdapter = adapter(mount, async (handle) => {
			const container = handle as HTMLElement;
			if (container.parentElement === hostA) throw new Error('detach unmount boom');
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		const [childA, childB] = badges.children;
		if (!childA || !childB) throw new Error('expected two children');

		hostA.remove();
		await vi.waitFor(() => expect(badges.children).toEqual([childB]), { interval: 1 });
		expect(childA.status).toBe('failed');
		expect(childA.lastError).toMatchObject({ code: 'MAKOO_INJECTION_CLEANUP_FAILED' });
		expect(badges.status).toBe('collecting');
		expect(badges.lastError).toBeUndefined();
		expect(notices).toEqual([]);

		mount.mockClear();
		document.body.append(hostA);
		await vi.advanceTimersByTimeAsync(0);
		expect(mount).not.toHaveBeenCalled();
		expect(badges.children).toEqual([childB]);
	});

	it('skips elements detached by an earlier mount in the same scan', async () => {
		const first = addBadge('a');
		const second = addBadge('b');
		const mount = vi.fn(({ container }: AdapterMountParams) => {
			if (container.parentElement === first) second.remove();
			return 'h';
		});
		const core = createMakoo();
		core.apply([
			injectEach({
				name: 'badges',
				injectAt: '.badge',
				adapter: adapter(mount),
				component: {}
			})
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		expect(mount).toHaveBeenCalledTimes(1);
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
	});

	it('collects newly matching targets while the group stays collecting', async () => {
		addBadge('a');
		const mounts: HTMLElement[] = [];
		const core = createMakoo();
		const plainAdapter = adapter(({ container }: AdapterMountParams) => {
			mounts.push(container);
			return container;
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		const firstChild = badges.children[0];
		const late = addBadge('b');
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		expect(badges.children[0]).toBe(firstChild);
		expect(mounts[1]?.parentElement).toBe(late);
		expect(badges.status).toBe('collecting');
	});

	it('notifies group subscribers when a Child enters or leaves children', async () => {
		addBadge('a');
		const core = createMakoo();
		const plainAdapter = adapter(({ container }: AdapterMountParams) => container);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		const seen: number[] = [];
		badges.subscribe(() => seen.push(badges.children.length));
		await vi.advanceTimersByTimeAsync(0);
		expect(seen).toEqual([1]);
		addBadge('b');
		await vi.advanceTimersByTimeAsync(0);
		expect(seen).toEqual([1, 2]);
		badges.children[0]?.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(seen).toEqual([1, 2, 1]);
	});

	it('keeps children in document order when a new match is inserted between existing ones', async () => {
		const first = addBadge('a');
		const third = addBadge('c');
		const mounts: HTMLElement[] = [];
		const core = createMakoo();
		const plainAdapter = adapter(({ container }: AdapterMountParams) => {
			mounts.push(container);
			return container;
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		const [childA, childC] = badges.children;
		const middle = document.createElement('span');
		middle.className = 'badge';
		middle.dataset.id = 'b';
		first.after(middle);
		await vi.waitFor(() => expect(badges.children).toHaveLength(3), { interval: 1 });
		expect(badges.children[0]).toBe(childA);
		expect(badges.children[2]).toBe(childC);
		expect(badges.children[1]).not.toBe(childA);
		expect(badges.children[1]).not.toBe(childC);
		expect(mounts.some((container) => container.parentElement === middle)).toBe(true);
		expect(first.compareDocumentPosition(middle) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
			Node.DOCUMENT_POSITION_FOLLOWING
		);
		expect(middle.compareDocumentPosition(third) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
			Node.DOCUMENT_POSITION_FOLLOWING
		);
		expect(badges.status).toBe('collecting');
	});

	it('clears the skip set on group stop then start so a failed host can remount', async () => {
		addBadge('a');
		addBadge('b');
		let failA = true;
		const core = createMakoo();
		const mount = vi.fn(({ container }: AdapterMountParams) => {
			if (failA && container.parentElement?.getAttribute('data-id') === 'a') {
				throw new Error('bad host');
			}
			return container;
		});
		const plainAdapter = adapter(mount);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		const statuses = () => badges.children.map((child) => child.status);
		await vi.waitFor(() => expect(statuses()).toEqual(['mounted', 'failed']), { interval: 1 });
		badges.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(badges.children).toEqual([]);
		failA = false;
		mount.mockClear();
		badges.start();
		expect(badges.status).toBe('collecting');
		await vi.waitFor(() => expect(statuses()).toEqual(['mounted', 'mounted']), { interval: 1 });
		expect(mount).toHaveBeenCalledTimes(2);
	});

	it('does not self-match elements rendered inside its own mounted container', async () => {
		addBadge('a');
		const mount = vi.fn(({ container }: AdapterMountParams) => {
			const nested = document.createElement('span');
			nested.className = 'badge';
			container.append(nested);
			return container;
		});
		const core = createMakoo();
		const plainAdapter = adapter(mount);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.advanceTimersByTimeAsync(0);
		expect(mount).toHaveBeenCalledOnce();
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
	});

	it('reports the group and a Child as stopping until the Child unmount settles', async () => {
		addBadge('a');
		let settleUnmount = () => {};
		let unmountStarted = false;
		const core = createMakoo();
		const plainAdapter = adapter(
			({ container }: AdapterMountParams) => container,
			() =>
				new Promise<void>((resolve) => {
					settleUnmount = resolve;
					unmountStarted = true;
				})
		);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		const [badge] = badges.children;
		badges.stop();
		expect(badges.status).toBe('stopping');
		expect(badge?.status).toBe('stopping');
		await vi.waitFor(() => expect(unmountStarted).toBe(true), { interval: 1 });
		settleUnmount();
		await vi.waitFor(() => expect(badges.status).toBe('idle'), { interval: 1 });
		expect(badge?.status).toBe('idle');
	});

	it('stops and removes the group, cleaning all live children', async () => {
		addBadge('a');
		addBadge('b');
		const unmount = vi.fn(async () => {});
		const core = createMakoo();
		const plainAdapter = adapter(({ container }: AdapterMountParams) => container, unmount);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		badges.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(unmount).toHaveBeenCalledTimes(2);
		expect(badges.status).toBe('idle');
		expect(badges.children).toHaveLength(0);
		badges.start();
		expect(badges.status).toBe('collecting');
		await vi.waitFor(() => expect(badges.children).toHaveLength(2), { interval: 1 });
		badges.remove();
		await vi.advanceTimersByTimeAsync(0);
		expect(() => core.injection('badges')).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_NOT_FOUND' })
		);
		expect(() => badges.start()).toThrow(
			expect.objectContaining({ code: 'MAKOO_INJECTION_REMOVED' })
		);
	});

	it('remounts a Child when its element reconnects while the previous Child is unmounting', async () => {
		const el = addBadge('a');
		let settleUnmount = () => {};
		let unmountStarted = false;
		const mount = vi.fn(({ container }: AdapterMountParams) => container);
		const core = createMakoo();
		const plainAdapter = adapter(mount, () => {
			unmountStarted = true;
			return new Promise<void>((resolve) => {
				settleUnmount = resolve;
			});
		});
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		const [firstChild] = badges.children;

		el.remove();
		await vi.waitFor(() => expect(unmountStarted).toBe(true), { interval: 1 });
		expect(firstChild?.status).toBe('stopping');
		expect(badges.children).toHaveLength(0);

		document.body.append(el);
		await vi.advanceTimersByTimeAsync(0);
		expect(badges.children).toHaveLength(0);
		expect(mount).toHaveBeenCalledTimes(1);

		settleUnmount();
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		expect(firstChild?.status).toBe('idle');
		expect(badges.children[0]).not.toBe(firstChild);
		expect(mount).toHaveBeenCalledTimes(2);
	});

	it('remounts a Child when only its container is removed while the host stays connected', async () => {
		addBadge('a');
		const containers: HTMLElement[] = [];
		const mount = vi.fn(({ container }: AdapterMountParams) => {
			containers.push(container);
			return container;
		});
		const unmount = vi.fn(async () => {});
		const core = createMakoo();
		const plainAdapter = adapter(mount, unmount);
		core.apply([
			injectEach({ name: 'badges', injectAt: '.badge', adapter: plainAdapter, component: {} })
		]);
		const badges = eachInjection(core, 'badges');
		handles.push(badges);
		await vi.waitFor(() => expect(badges.children).toHaveLength(1), { interval: 1 });
		const [firstChild] = badges.children;

		containers[0]?.remove();
		await vi.waitFor(() => expect(mount).toHaveBeenCalledTimes(2), { interval: 1 });
		expect(unmount).toHaveBeenCalledTimes(1);
		expect(firstChild?.status).toBe('idle');
		expect(badges.children).toHaveLength(1);
		expect(badges.children[0]).not.toBe(firstChild);
	});
});
