import { resolveAdapter } from '../../adapter/adapterTag';
import type { MountAdapter } from '../../adapter/types';

/** An Each Injection declaration created by `injectEach()`; inert until applied. */
export type ComponentEachDeclaration<TComponent = unknown, TProps = unknown> = Readonly<
	ComponentEachInput<TComponent, TProps> & {
		adapter: MountAdapter<TComponent, TProps>;
		kind: 'component-each';
	}
>;

/** Options for `injectEach()`: mount the same component on every matching host element. */
export interface ComponentEachInput<TComponent = unknown, TProps = unknown> {
	/** Injection name, unique among the top-level injections of a Core Instance. */
	name: string;
	/** CSS selector; every current match receives a Child Injection (document order). */
	injectAt: string;
	/** The component adapter that mounts `component`. Defaults to the adapter `makoo()` detected for `component` at build time; set it to override detection. */
	adapter?: MountAdapter<TComponent, TProps>;
	component: NoInfer<TComponent>;
	props?: NoInfer<TProps>;
}

/**
 * Resolves the adapter immediately and throws `MAKOO_ADAPTER_UNRESOLVED` if neither `adapter` nor a
 * makoo() tag is present.
 * Remaining validation happens when the declaration is applied.
 *
 * @example
 * ```ts
 * makoo.apply([injectEach({ name: 'badges', injectAt: '.badge', component: Badge })]);
 * ```
 */
export function injectEach<TComponent = unknown, TProps = unknown>(
	input: ComponentEachInput<TComponent, TProps>
): ComponentEachDeclaration<TComponent, TProps> {
	return { ...input, adapter: resolveAdapter(input), kind: 'component-each' };
}
