import { resolveAdapter } from '../../adapter/adapterTag';
import type { MountAdapter } from '../../adapter/types';
import type { ListenerDeclaration } from '../listen/declaration';

/** A component declaration created by `inject()`; it does nothing until applied to a Core Instance. */
export type ComponentDeclaration<TComponent = unknown, TProps = unknown> = Readonly<
	ComponentInput<TComponent, TProps> & {
		adapter: MountAdapter<TComponent, TProps>;
		kind: 'component';
	}
>;

/** Options for `inject()`: a framework component to mount into a host page element. */
export interface ComponentInput<TComponent = unknown, TProps = unknown> {
	/** Injection name, unique among the top-level injections of a Core Instance. */
	name: string;
	/** CSS selector of the mount target; the first match receives the component container. */
	injectAt: string;
	/** The component adapter that mounts `component`. Defaults to the adapter `makoo()` detected for `component` at build time; set it to override detection. */
	adapter?: MountAdapter<TComponent, TProps>;
	component: NoInfer<TComponent>;
	props?: NoInfer<TProps>;
	/** DOM search budget in milliseconds. Defaults to 15000. */
	timeout?: number;
	/** Recover when the mount target or component container becomes invalid. */
	reinject?: boolean;
	/** Named host-page listeners owned by this component. */
	listeners?: readonly Omit<ListenerDeclaration, 'reinject'>[];
}

/**
 * Resolves the adapter immediately and throws `MAKOO_ADAPTER_UNRESOLVED` if neither `adapter` nor a
 * makoo() tag is present.
 * Remaining validation happens when the declaration is applied.
 *
 * @example
 * ```ts
 * makoo.apply([inject({ name: 'panel', injectAt: '#sidebar', component: Panel })]);
 * ```
 */
export function inject<TComponent = unknown, TProps = unknown>(
	input: ComponentInput<TComponent, TProps>
): ComponentDeclaration<TComponent, TProps> {
	return { ...input, adapter: resolveAdapter(input), kind: 'component' };
}
