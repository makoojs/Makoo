import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MakooError } from '../../src';
import {
	type Appearance,
	DEFAULT_MATCH_TIMEOUT,
	type MatchContext,
	type MatchHandle,
	type MatchOptions,
	match
} from '../../src/runtime/match';
import { createDomObserver } from '../../src/runtime/observer';
import { createScope, type Scope, type ScopeOptions } from '../../src/runtime/scope/scope';

const live: Scope[] = [];

const createRootScope = (options: Omit<ScopeOptions, 'setup'> = {}) =>
	createScope({
		...options,
		changed: () => {},
		scopeCallbacks: { depth: 0 },
		operation: (run) => run(),
		setup: () => {}
	});

function createTestBed() {
	const operation = <T>(run: () => T): T => run();
	const locks = new WeakSet<Element>();
	const context: MatchContext = {
		observer: createDomObserver(operation),
		operation,
		changed: vi.fn(),
		ended: vi.fn(),
		name: 'mount',
		isLocked: (el) => locks.has(el),
		lock: (el) => locks.add(el)
	};
	const scope = createRootScope();
	live.push(scope);
	return { scope, context, locks };
}

function matchInScope(
	scope: Scope,
	selector: string,
	options: MatchOptions,
	context: MatchContext,
	fn: (appearance: Appearance) => void | Promise<void>
): MatchHandle {
	let handle!: MatchHandle;
	scope.spawn({
		setup: (matchScope) => {
			handle = match(matchScope, selector, options, context);
			handle.step(fn);
		}
	});
	return handle;
}

const flush = () => vi.advanceTimersByTimeAsync(0);

const lastError = (scope: Scope) => scope.outcome?.error as MakooError;

describe('match', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		document.body.innerHTML = '';
	});

	afterEach(() => {
		for (const scope of live.splice(0)) scope.stop();
		vi.useRealTimers();
		document.body.innerHTML = '';
	});

	describe('first mode', () => {
		const first = { mode: 'first' as const };

		it('runs setup synchronously on an already-connected element', () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context } = createTestBed();
			const setup = vi.fn();
			const handle = matchInScope(scope, '.t', first, context, setup);

			expect(setup).toHaveBeenCalledTimes(1);
			expect(setup).toHaveBeenCalledWith(
				expect.objectContaining({ element: document.querySelector('.t') })
			);
			expect(handle.appearances()).toEqual([document.querySelector('.t')]);
		});

		it('waits for an element to appear, then spawns an appearance for it', async () => {
			const { scope, context } = createTestBed();
			const setup = vi.fn();
			const handle = matchInScope(scope, '.t', { ...first, timeout: 5000 }, context, setup);

			expect(setup).not.toHaveBeenCalled();
			document.body.innerHTML = '<div class="t"></div>';
			await flush();

			expect(setup).toHaveBeenCalledTimes(1);
			expect(handle.appearances()).toHaveLength(1);
		});

		it('fails the scope with TARGET_WAIT_TIMEOUT after the timeout', async () => {
			const { scope, context } = createTestBed();
			matchInScope(scope, '.t', { ...first, timeout: 1000 }, context, vi.fn());

			await vi.advanceTimersByTimeAsync(1000);

			expect(scope.outcome?.reason).toBe('failed');
			expect(lastError(scope).code).toBe('MAKOO_TARGET_WAIT_TIMEOUT');
			expect(lastError(scope).details).toMatchObject({
				name: 'mount',
				selector: '.t',
				timeout: 1000
			});
		});

		it('does not restart the timeout on unrelated mutations while waiting', async () => {
			const { scope, context } = createTestBed();
			matchInScope(scope, '.t', { ...first, timeout: 1000 }, context, vi.fn());

			await vi.advanceTimersByTimeAsync(800);
			document.body.insertAdjacentHTML('beforeend', '<div class="u"></div>');
			await vi.advanceTimersByTimeAsync(199);
			expect(scope.isEnded).toBe(false);
			await vi.advanceTimersByTimeAsync(1);
			expect(lastError(scope).code).toBe('MAKOO_TARGET_WAIT_TIMEOUT');
		});

		it('uses the default timeout when none is given', async () => {
			const { scope, context } = createTestBed();
			matchInScope(scope, '.t', first, context, vi.fn());
			await vi.advanceTimersByTimeAsync(DEFAULT_MATCH_TIMEOUT);
			expect(lastError(scope).code).toBe('MAKOO_TARGET_WAIT_TIMEOUT');
		});

		it('fails with the detached error when the element leaves without reinject', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context } = createTestBed();
			matchInScope(scope, '.t', first, context, vi.fn());

			document.querySelector('.t')?.remove();
			await flush();

			expect(scope.outcome?.reason).toBe('failed');
			expect(lastError(scope)).toMatchObject({
				code: 'MAKOO_TARGET_DETACHED',
				details: { name: 'mount', selector: '.t' }
			});
		});

		it('reinjects after leave and restarts the timeout each round', async () => {
			const { scope, context } = createTestBed();
			const setup = vi.fn();
			const handle = matchInScope(
				scope,
				'.t',
				{ ...first, reinject: true, timeout: 1000 },
				context,
				setup
			);

			document.body.innerHTML = '<div class="t">one</div>';
			await flush();
			expect(setup).toHaveBeenCalledTimes(1);

			// First round leaves → wait restarts; the clock starts from zero
			document.querySelector('.t')?.remove();
			await flush();
			expect(scope.isEnded).toBe(false);
			expect(handle.appearances()).toHaveLength(0);

			await vi.advanceTimersByTimeAsync(999);
			expect(scope.isEnded).toBe(false);

			document.body.innerHTML = '<div class="t">two</div>';
			await flush();
			expect(setup).toHaveBeenCalledTimes(2);
			expect(setup.mock.calls[1][0].element).not.toBe(setup.mock.calls[0][0].element);
		});

		it('fails when a reinject round exceeds its timeout', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context } = createTestBed();
			matchInScope(scope, '.t', { ...first, reinject: true, timeout: 500 }, context, vi.fn());
			expect(scope.outcome).toBeUndefined();

			document.querySelector('.t')?.remove();
			await flush();
			await vi.advanceTimersByTimeAsync(500);

			expect(lastError(scope).code).toBe('MAKOO_TARGET_WAIT_TIMEOUT');
		});

		it('locks the element and fails instead of reinjecting after a cleanup failure', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context, locks } = createTestBed();
			const el = document.querySelector('.t') as Element;
			matchInScope(scope, '.t', { ...first, reinject: true }, context, (appearance) => {
				appearance.scope.onCleanup(() => {
					throw new Error('unmount failed');
				});
			});

			el.remove();
			await flush();

			expect(locks.has(el)).toBe(true);
			expect(scope.outcome).toMatchObject({
				reason: 'failed',
				cleanupErrors: [expect.objectContaining({ message: 'unmount failed' })]
			});

			// Re-attaching the element does not revive the failed scope
			document.body.appendChild(el);
			await flush();
			expect(scope.isEnded).toBe(true);
		});

		it('skips residue-locked elements and reports the skipped count on timeout', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context, locks } = createTestBed();
			locks.add(document.querySelector('.t') as Element);
			const setup = vi.fn();
			matchInScope(scope, '.t', { ...first, timeout: 500 }, context, setup);

			await vi.advanceTimersByTimeAsync(500);

			expect(setup).not.toHaveBeenCalled();
			expect(lastError(scope).details).toMatchObject({ lockedSkipped: 1 });
		});

		it('stops matching once its scope is stopped', async () => {
			const { scope, context } = createTestBed();
			const setup = vi.fn();
			matchInScope(scope, '.t', { ...first, timeout: 5000 }, context, setup);
			scope.stop();

			document.body.innerHTML = '<div class="t"></div>';
			await flush();
			await vi.advanceTimersByTimeAsync(5000);

			expect(setup).not.toHaveBeenCalled();
		});
	});

	describe('all mode', () => {
		it('collects every matching element in document order', () => {
			document.body.innerHTML =
				'<i class="t">a</i><b><i class="t">b</i></b><i class="t">c</i>';
			const { scope, context } = createTestBed();
			const setup = vi.fn();
			const handle = matchInScope(scope, 'i.t', { mode: 'all' }, context, setup);

			expect(setup).toHaveBeenCalledTimes(3);
			expect(handle.appearances()).toEqual([...document.querySelectorAll('i.t')]);
		});

		it('collects elements appearing later without remounting known ones', async () => {
			document.body.innerHTML = '<div class="t">a</div>';
			const { scope, context } = createTestBed();
			const setup = vi.fn();
			matchInScope(scope, '.t', { mode: 'all' }, context, setup);

			document.body.insertAdjacentHTML('beforeend', '<div class="t">b</div>');
			await flush();

			expect(setup).toHaveBeenCalledTimes(2);
			expect(setup.mock.calls[1][0].element.textContent).toBe('b');
		});

		it('keeps an element whose setup failed from remounting until it leaves', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context } = createTestBed();
			const el = document.querySelector('.t') as Element;
			const setup = vi.fn(() => {
				throw new Error('mount exploded');
			});
			const ended = vi.mocked(context.ended);
			matchInScope(scope, '.t', { mode: 'all' }, context, setup);
			await flush();

			// isolate: the host scope is unaffected
			expect(scope.isEnded).toBe(false);
			expect(ended).toHaveBeenCalledWith(el, expect.objectContaining({ reason: 'failed' }));

			// The element is still in the DOM: later scans do not retry it
			document.body.insertAdjacentHTML('beforeend', '<div class="t">b</div>');
			await flush();
			expect(setup).toHaveBeenCalledTimes(2);
			expect(setup).toHaveBeenNthCalledWith(
				2,
				expect.objectContaining({
					element: expect.objectContaining({ textContent: 'b' })
				})
			);

			// Failed element leaves → entry removed → re-adding it can remount
			el.remove();
			await flush();
			document.body.appendChild(el);
			await flush();
			expect(setup).toHaveBeenCalledTimes(3);
			expect(setup).toHaveBeenNthCalledWith(3, expect.objectContaining({ element: el }));
		});

		it('lists an element that ended with an error in failed() until it leaves', async () => {
			document.body.innerHTML = '<div class="t"></div><div class="t"></div>';
			const { scope, context } = createTestBed();
			const [bad] = document.querySelectorAll('.t');
			const handle = matchInScope(scope, '.t', { mode: 'all' }, context, (appearance) => {
				if (appearance.element === bad) throw new Error('mount exploded');
			});
			await flush();
			expect(handle.failed()).toEqual([bad]);
			expect(handle.appearances()).toHaveLength(1);

			vi.mocked(context.changed).mockClear();
			bad.remove();
			await flush();
			expect(handle.failed()).toEqual([]);
			expect(context.changed).toHaveBeenCalled();
		});

		it('lists no failed element once the match scope has ended', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context } = createTestBed();
			const handle = matchInScope(scope, '.t', { mode: 'all' }, context, () => {
				throw new Error('mount exploded');
			});
			await flush();
			expect(handle.failed()).toHaveLength(1);

			scope.stop();
			await flush();
			expect(handle.failed()).toEqual([]);
		});

		it('ends an appearance when its element leaves and remounts on return', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context } = createTestBed();
			const el = document.querySelector('.t') as Element;
			const ended = vi.mocked(context.ended);
			const handle = matchInScope(scope, '.t', { mode: 'all' }, context, vi.fn());

			el.remove();
			await flush();
			expect(ended).toHaveBeenCalledWith(el, expect.objectContaining({ reason: 'left' }));
			expect(handle.appearances()).toHaveLength(0);

			document.body.appendChild(el);
			await flush();
			expect(handle.appearances()).toEqual([el]);
		});

		it('remounts on the next scan when leave() is called but the element still matches', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context } = createTestBed();
			const el = document.querySelector('.t') as Element;
			let currentAppearance: Appearance | undefined;
			const setup = vi.fn((appearance: Appearance) => {
				currentAppearance = appearance;
			});
			const handle = matchInScope(scope, '.t', { mode: 'all' }, context, setup);

			currentAppearance?.leave();
			await flush();
			expect(context.ended).toHaveBeenCalledWith(
				el,
				expect.objectContaining({ reason: 'left' })
			);
			expect(handle.appearances()).toHaveLength(0);

			document.body.insertAdjacentHTML('beforeend', '<div class="u"></div>');
			await flush();
			expect(setup).toHaveBeenCalledTimes(2);
			expect(handle.appearances()).toHaveLength(1);
		});

		it('keeps the stopped reason when appearance cleanup calls leave', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context } = createTestBed();
			const el = document.querySelector('.t') as Element;
			const ended = vi.mocked(context.ended);
			let currentAppearance: Appearance | undefined;
			matchInScope(scope, '.t', { mode: 'all' }, context, (appearance) => {
				currentAppearance = appearance;
				appearance.scope.onCleanup(() => appearance.leave());
			});

			currentAppearance?.scope.stop();
			await flush();

			expect(ended).toHaveBeenCalledTimes(1);
			expect(ended).toHaveBeenCalledWith(el, expect.objectContaining({ reason: 'stopped' }));
		});

		it('never remounts an element whose appearance was stopped', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context } = createTestBed();
			let currentAppearance: Appearance | undefined;
			const setup = vi.fn((appearance: Appearance) => {
				currentAppearance = appearance;
			});
			matchInScope(scope, '.t', { mode: 'all' }, context, setup);

			currentAppearance?.scope.stop();
			expect(currentAppearance?.scope.isEnded).toBe(true);

			document.body.insertAdjacentHTML('beforeend', '<div class="u"></div>');
			await flush();
			expect(setup).toHaveBeenCalledTimes(1);
			expect(scope.isEnded).toBe(false);
		});

		it('skips residue-locked elements', async () => {
			document.body.innerHTML = '<div class="t">a</div><div class="t">b</div>';
			const { scope, context, locks } = createTestBed();
			locks.add(document.querySelectorAll('.t')[0]);
			const setup = vi.fn();
			matchInScope(scope, '.t', { mode: 'all' }, context, setup);

			expect(setup).toHaveBeenCalledTimes(1);
			expect(setup.mock.calls[0][0].element.textContent).toBe('b');
		});

		it('never matches elements inside an excluded container', async () => {
			document.body.innerHTML = '<div class="t"><div class="t"></div></div>';
			const { scope, context } = createTestBed();
			const setup = vi.fn((appearance: Appearance) => {
				appearance.exclude(appearance.element);
			});
			const handle = matchInScope(scope, '.t', { mode: 'all' }, context, setup);

			// The outer appearance excludes its own container; nested elements inside are never matched
			expect(setup).toHaveBeenCalledTimes(1);
			expect(handle.appearances()).toEqual([document.querySelector('.t')]);

			document.body.insertAdjacentHTML(
				'beforeend',
				'<div class="t"><div class="t"></div></div>'
			);
			await flush();
			expect(setup).toHaveBeenCalledTimes(2);
		});

		it('locks the element and isolates mid-flight cleanup failures', async () => {
			document.body.innerHTML = '<div class="t">a</div><div class="t">b</div>';
			const { scope, context, locks } = createTestBed();
			const [a] = document.querySelectorAll('.t');
			let appearanceA: Appearance | undefined;
			matchInScope(scope, '.t', { mode: 'all' }, context, (appearance) => {
				if (appearance.element === a) {
					appearanceA = appearance;
					appearance.scope.onCleanup(() => {
						throw new Error('child cleanup failed');
					});
				}
			});

			appearanceA?.scope.stop();
			await flush();

			expect(locks.has(a)).toBe(true);
			expect(scope.isEnded).toBe(false);
			scope.stop();
			await flush();
			expect(scope.outcome?.cleanupErrors).toEqual([]);
		});

		it('folds child cleanup errors into the group outcome during teardown', async () => {
			document.body.innerHTML = '<div class="t">a</div><div class="t">b</div>';
			const { scope, context } = createTestBed();
			matchInScope(scope, '.t', { mode: 'all' }, context, (appearance) => {
				if (appearance.element.textContent === 'a')
					appearance.scope.onCleanup(() => {
						throw new Error('child cleanup failed');
					});
			});

			scope.stop();
			await flush();

			expect(scope.outcome?.cleanupErrors).toEqual([
				expect.objectContaining({ message: 'child cleanup failed' })
			]);
		});
	});

	describe('bookkeeping', () => {
		it('fires changed when appearances come and go', async () => {
			document.body.innerHTML = '<div class="t"></div>';
			const { scope, context } = createTestBed();
			matchInScope(scope, '.t', { mode: 'all' }, context, vi.fn());
			expect(context.changed).toHaveBeenCalledTimes(1);

			document.querySelector('.t')?.remove();
			await flush();
			expect(context.changed).toHaveBeenCalledTimes(2);
		});

		it('ends every appearance when the host scope is stopped', async () => {
			document.body.innerHTML = '<div class="t">a</div><div class="t">b</div>';
			const { scope, context } = createTestBed();
			const ended = vi.mocked(context.ended);
			matchInScope(scope, '.t', { mode: 'all' }, context, vi.fn());

			scope.stop();
			await flush();

			expect(ended).toHaveBeenCalledTimes(2);
			for (const [, outcome] of ended.mock.calls) {
				expect(outcome.reason).toBe('stopped');
			}
		});
	});
});
