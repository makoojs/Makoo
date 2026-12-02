/** An Each Injection declaration created by `injectEach()`; inert until applied. */
export type ComponentEachDeclaration<TComponent = unknown, TProps = unknown> = Readonly<
	ComponentEachInput<TComponent, TProps> & { kind: 'component-each' }
>;

/** Options for `injectEach()`: mount the same component on every matching host element. */
export interface ComponentEachInput<TComponent = unknown, TProps = unknown> {
	/** Injection name, unique among the top-level injections of a Core Instance. */
	name: string;
	/** CSS selector; every current match receives a Child Injection (document order). */
	injectAt: string;
	/** Name of a component adapter registered with `useAdapter()`. */
	adapter: string;
	/** The framework component, passed to the adapter unchanged. */
	component: TComponent;
	/** Root props, shared by reference across every Child. */
	props?: TProps;
}

/**
 * Declares an Each Injection: one Child per matching mount target. Validation happens on apply.
 *
 * @example
 * ```ts
 * makoo.apply([injectEach({ name: 'badges', injectAt: '.badge', adapter: 'vue', component: Badge })]);
 * ```
 */
export function injectEach<TComponent = unknown, TProps = unknown>(
	input: ComponentEachInput<TComponent, TProps>
): ComponentEachDeclaration<TComponent, TProps> {
	return { ...input, kind: 'component-each' };
}
