import type { ListenerDeclaration } from '../listen/declaration';

/** A component declaration created by `inject()`; it does nothing until applied to a Core Instance. */
export type ComponentDeclaration<TComponent = unknown, TProps = unknown> = Readonly<
	ComponentInput<TComponent, TProps> & { kind: 'component' }
>;

/** Options for `inject()`: a framework component to mount into a host page element. */
export interface ComponentInput<TComponent = unknown, TProps = unknown> {
	/** Injection name, unique among the top-level injections of a Core Instance. */
	name: string;
	/** CSS selector of the mount target; the first match receives the component container. */
	injectAt: string;
	/** Name of a component adapter registered with `useAdapter()`. */
	adapter: string;
	/** The framework component, passed to the adapter unchanged. */
	component: TComponent;
	/** Root props, passed to the adapter unchanged. */
	props?: TProps;
	/** DOM search budget in milliseconds. Defaults to 15000. */
	timeout?: number;
	/** Recover when the mount target or component container becomes invalid. */
	reinject?: boolean;
	/** Named host-page listeners owned by this component. */
	listeners?: readonly Omit<ListenerDeclaration, 'reinject'>[];
}

/**
 * Declares a component injection. Validation happens when the declaration is applied.
 *
 * @example
 * ```ts
 * makoo.apply([inject({ name: 'panel', injectAt: '#sidebar', adapter: 'vue', component: Panel })]);
 * ```
 */
export function inject<TComponent = unknown, TProps = unknown>(
	input: ComponentInput<TComponent, TProps>
): ComponentDeclaration<TComponent, TProps> {
	return { ...input, kind: 'component' };
}
