import { coreErrors } from '../error/coreErrors';
import type { DOMObserver } from './observer';
import { hasScopeErrors, type Scope, type ScopeOutcome } from './scope/scope';

// Options

export type AllMatchOptions = {
	// Mode
	mode: 'all';
};

export type FirstMatchOptions = {
	// Mode
	mode: 'first';

	// Waiting and reinjection
	reinject?: boolean;
	timeout?: number;
};

export type MatchOptions = AllMatchOptions | FirstMatchOptions;

export const DEFAULT_MATCH_TIMEOUT = 15_000;

// Context

/** Framework-side wiring of one `match` call: reporting, locks and instance machinery. */
export type MatchContext = {
	// Reporting
	changed(): void;
	/** Called once per appearance with its outcome, before `changed`. */
	ended(element: Element, outcome: AppearanceOutcome): void;
	/** Owner name used in wait-timeout and detached errors. */
	name: string;

	// Residue locks
	isLocked(element: Element): boolean;
	lock(element: Element): void;

	// Instance machinery
	observer: DOMObserver;
	operation<T>(run: () => T): T;
};

// Results

/**
 * One element's matched span: the element, the child scope match spawned for it, and the
 * DOM-only verbs.
 */
export type Appearance = {
	readonly element: Element;
	readonly scope: Scope;
	/** Excludes a container element (e.g. the component's own root) from future matching. */
	exclude(container: Element): void;
	/**
	 * Ends this appearance with reason `'left'` (e.g. its container was removed by the host), unless
	 * an in-flight start step or an escalating child scope fails before sealing, in which case the
	 * outcome becomes `'failed'`. No-op once ended.
	 */
	leave(): void;
};

export type AppearanceOutcome = Omit<ScopeOutcome, 'reason'> & {
	readonly reason: ScopeOutcome['reason'] | 'left';
};

export type MatchHandle = {
	/** Live appearances (started, scope still alive) in document order. */
	appearances(): readonly Element[];
	/** `all` only: elements whose appearance ended with an error and that are still connected; empty once the match has ended. */
	failed(): readonly Element[];
	step(fn: (appearance: Appearance) => void | Promise<void>): void;
};

/**
 * The only DOM lifecycle primitive. `match` discovers elements matching `selector` and keeps each
 * appearance alive while its element stays connected: `first` keeps at most one (with wait
 * timeout, optional reinject after leave, escalate supervision); `all` collects every match
 * (isolate supervision). Cleanup failures always residue-lock the element.
 */
export function match(
	scope: Scope,
	selector: string,
	options: MatchOptions,
	context: MatchContext
): MatchHandle {
	// Entry bookkeeping
	// An `all` appearance that ended with an error stays here until its element leaves
	const entries = new Map<Element, Appearance>();
	const steps: ((appearance: Appearance) => void | Promise<void>)[] = [];
	const excludedContainers = new Set<Element>();
	let lockedSkipCount = 0;
	const stoppedElements = new WeakSet<Element>();

	// Subscription and timer
	const observerAbort = new AbortController();
	let waitTimer: ReturnType<typeof setTimeout> | undefined;

	// Entry queries
	const hasLiveAppearance = () => {
		for (const entry of entries.values()) if (!entry.scope.isEnded) return true;
		return false;
	};

	const isInsideExcludedContainer = (element: Element) => {
		for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement)
			if (excludedContainers.has(ancestor)) return true;
		return false;
	};

	// Matching
	const scan = () => {
		if (scope.isEnded) return;
		// Leave detection: live entries leave, failed ones are dropped once their element leaves the DOM
		for (const [element, entry] of [...entries]) {
			if (element.isConnected) continue;
			if (!entry.scope.outcome) entry.leave();
			else if (entries.delete(element)) context.changed();
		}
		lockedSkipCount = 0;
		// `first` spawns nothing new until the previous Appearance has sealed and left `entries`
		if (options.mode !== 'first' || entries.size === 0) {
			for (const element of document.querySelectorAll(selector)) {
				if (scope.isEnded) return;
				if (
					// The snapshot is stale once user code runs: re-check connectivity at spawn time
					!element.isConnected ||
					entries.has(element) ||
					stoppedElements.has(element) ||
					isInsideExcludedContainer(element)
				)
					continue;
				if (context.isLocked(element)) {
					lockedSkipCount++;
					continue;
				}
				spawnAppearance(element);
				if (options.mode === 'first') break;
			}
		}
		refreshWaitTimer();
	};

	const spawnAppearance = (element: Element) => {
		let hasLeft = false;
		let spawned: Appearance | undefined;
		scope.spawn({
			setup: (appearanceScope) => {
				const appearance: Appearance = {
					element,
					scope: appearanceScope,
					exclude(container) {
						excludedContainers.add(container);
						appearanceScope.onCleanup(() => {
							excludedContainers.delete(container);
						});
					},
					leave() {
						if (appearanceScope.isEnded) return;
						hasLeft = true;
						appearanceScope.stop();
					}
				};
				spawned = appearance;
				for (const fn of steps) appearanceScope.onStart(() => fn(appearance));
			},
			supervision: options.mode === 'all' ? 'isolate' : 'escalate',

			ended: (outcome) =>
				onAppearanceEnded(
					element,
					hasLeft && outcome.reason === 'stopped'
						? { ...outcome, reason: 'left' }
						: outcome
				)
		});
		if (!spawned) return; // born ended: setup never ran
		entries.set(element, spawned);
		context.changed();
	};

	// Appearance end
	const onAppearanceEnded = (element: Element, outcome: AppearanceOutcome) => {
		// A failed element is skipped only while it stays; one that already left can match again on return
		if (options.mode !== 'all' || !element.isConnected || !hasScopeErrors(outcome))
			entries.delete(element);
		// `stoppedElements` covers a child's own stop(); the whole WeakSet dies with this match instance,
		// so group teardown adding entries is harmless.
		if (options.mode === 'all' && outcome.reason === 'stopped') stoppedElements.add(element);
		if (outcome.cleanupErrors.length) context.lock(element);
		context.ended(element, outcome);
		context.changed();
		if (
			options.mode === 'first' &&
			outcome.reason === 'left' &&
			!outcome.cleanupErrors.length &&
			!scope.isEnded
		) {
			if (options.reinject) scan();
			else
				scope.fail(
					coreErrors.createRecorded('MAKOO_TARGET_DETACHED', {
						details: {
							name: context.name,
							selector
						}
					})
				);
		}
	};

	// Wait timer
	const refreshWaitTimer = () => {
		if (options.mode !== 'first') return;
		if (hasLiveAppearance() || scope.isEnded) {
			clearTimeout(waitTimer);
			waitTimer = undefined;
			return;
		}
		// The clock runs in wait rounds: it arms only when a wait begins; scans during a wait do not reset it
		if (waitTimer !== undefined) return;
		const timeout = options.timeout ?? DEFAULT_MATCH_TIMEOUT;
		waitTimer = setTimeout(() => {
			waitTimer = undefined;
			context.operation(() => {
				if (scope.isEnded || hasLiveAppearance()) return;
				scope.fail(
					coreErrors.createRecorded('MAKOO_TARGET_WAIT_TIMEOUT', {
						details: {
							name: context.name,
							selector,
							timeout,
							...(lockedSkipCount ? { lockedSkipped: lockedSkipCount } : {})
						}
					})
				);
			});
		}, timeout);
	};

	// Start
	scope.onCleanup(() => {
		observerAbort.abort();
		clearTimeout(waitTimer);
	});
	scope.onStart(() => {
		context.observer.subscribe(scan, observerAbort.signal);
		scan();
	});

	return {
		appearances() {
			const elements: Element[] = [];
			for (const [element, entry] of entries)
				if (entry.scope.isStarted) elements.push(element);
			return elements.sort((a, b) =>
				a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
			);
		},
		failed() {
			const elements: Element[] = [];
			if (scope.isEnded) return elements;
			for (const [element, entry] of entries) if (entry.scope.outcome) elements.push(element);
			return elements;
		},
		step(fn) {
			steps.push(fn);
		}
	};
}
