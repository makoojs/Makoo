import type { MakooError } from '../../error/MakooError';
import type { InjectionKind, MatchTarget } from '../../runtime/injection';
import { checkSelector } from '../../runtime/selector';
import type { ComponentEachDeclaration } from './declaration';

/**
 * The run phase of an Each Injection.
 *
 * - `idle`: not started yet, or stopped. A `start()` (including the one `apply` issues)
 *   leaves it here while a removed injection with the same name is still tearing down; it
 *   starts once that one settles.
 * - `collecting`: started; mounting current matches and waiting for later ones. Zero matches
 *   stay here without a target-wait timeout.
 * - `stopping`: ending (from `stop()`, `remove()`, or `dispose()`), and its asynchronous teardown
 *   (e.g. waiting for any Child's in-flight mount or unmount) has not settled yet. Unless removed
 *   or disposed, a `start()` issued now runs once teardown settles.
 * - `failed`: a group-level orchestration or cleanup failure; see `lastError`.
 */
export type ComponentEachStatus = 'idle' | 'collecting' | 'stopping' | 'failed';

/**
 * The run phase of one Child Injection under an Each Injection:
 *
 * - `idle`: mounting has not settled yet (not yet in `children`), or stopped.
 * - `mounted`: mounted and present in `children`.
 * - `stopping`: ending (stopped, host left, or failing), and its teardown (waiting for an
 *   in-flight mount or the adapter's unmount) has not settled yet.
 * - `failed`: mount or cleanup failed; see `lastError`. Stays in `children` while its element
 *   stays connected and the group keeps running.
 */
export type ChildStatus = 'idle' | 'mounted' | 'stopping' | 'failed';

/**
 * One Child Injection under an Each Injection: flattened control, status, and subscription.
 * Not registered in the top-level name map, so there is no `start` or `remove`.
 */
export type ChildInjection = {
	readonly kind: 'component-child';
	readonly name: string;
	readonly status: ChildStatus;
	readonly lastError: MakooError | undefined;
	stop(): void;
	subscribe(fn: () => void): () => void;
};

/**
 * A top-level Each Injection: flattened group control, status, subscription, and a live
 * snapshot of its Children: mounted ones in document order, then failed ones.
 */
export type ComponentEachInjection = {
	readonly kind: 'component-each';
	readonly name: string;
	readonly status: ComponentEachStatus;
	readonly lastError: MakooError | undefined;
	readonly children: readonly ChildInjection[];
	start(): void;
	stop(): void;
	remove(): void;
	subscribe(fn: () => void): () => void;
};

/** The `injectEach` injection kind: `all`-mode match + one bound Child unit per element. */
export const componentEachKind: InjectionKind<ComponentEachDeclaration, ComponentEachInjection> = {
	kind: 'component-each',
	active: 'collecting',
	resolve(declaration) {
		checkSelector('injectAt', declaration.injectAt);
		return declaration;
	},
	create(declaration, injectionContext) {
		const children = new WeakMap<Element, ChildInjection>();
		let target: MatchTarget | undefined;
		let sequence = 0;

		return {
			expose: {
				get children() {
					if (!target) return [];
					return [...target.appearances(), ...target.failed()].map(
						(element) => children.get(element) as ChildInjection
					);
				}
			},
			setup(setupContext) {
				target = setupContext.match('all', declaration.injectAt);
				setupContext.forEach(target, (element) => {
					const node = injectionContext.stateNode({
						name: `${declaration.name}#${sequence++}`,
						active: 'mounted',
						waiting: 'idle'
					});
					const child = node.flatten({
						kind: 'component-child' as const,
						name: node.name,
						stop: node.stop
					});
					node.bind(child);
					children.set(element, child);
				});
				setupContext.mount(target, declaration);
			}
		};
	}
};
