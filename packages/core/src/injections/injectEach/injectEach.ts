import type { MakooError } from '../../error/MakooError';
import type { InjectionKind } from '../../runtime/injection';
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
 * - `stopping`: stopped, and its cleanup (some Child's unmount) has not settled yet.
 *   A `start()` issued now runs once the cleanup settles.
 * - `failed`: a group-level orchestration or cleanup failure; see `lastError`.
 */
export type ComponentEachStatus = 'idle' | 'collecting' | 'stopping' | 'failed';

/**
 * The run phase of one Child Injection under an Each Injection; `stopping` means its adapter's
 * unmount has not settled yet.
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
 * document-order snapshot of currently mounted Children.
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
		const live = new Map<Element, ChildInjection>();
		let sequence = 0;

		return {
			expose: {
				get children() {
					return [...live.entries()]
						.sort(([a], [b]) =>
							a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
						)
						.map(([, child]) => child);
				}
			},
			setup(setupContext) {
				setupContext.match('all', declaration.injectAt, (element) => {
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
					setupContext.mount(declaration);
					live.set(element, child);
					setupContext.onCleanup(() => {
						live.delete(element);
					});
				});
			}
		};
	}
};
