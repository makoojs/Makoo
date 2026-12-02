import type { BaseInjection, InjectionKind } from '../runtime/injection';
import type { ComponentDeclaration } from './inject/declaration';
import type { ComponentInjection } from './inject/inject';
import { componentKind } from './inject/inject';
import type { ComponentEachDeclaration } from './injectEach/declaration';
import type { ComponentEachInjection } from './injectEach/injectEach';
import { componentEachKind } from './injectEach/injectEach';
import type { ListenerDeclaration } from './listen/declaration';
import type { ListenerInjection } from './listen/listen';
import { listenerKind } from './listen/listen';

/** A declaration accepted by {@link MakooRuntime.apply}, created with `listen()`, `inject()`, or `injectEach()`. */
export type InjectionDeclaration =
	| ListenerDeclaration
	| ComponentDeclaration
	| ComponentEachDeclaration;

export type Injection = ComponentInjection | ComponentEachInjection | ListenerInjection;

/** Declaration `kind` → injection definition on the unified pipeline. */
export const kinds: Record<string, InjectionKind<unknown, BaseInjection>> = {
	component: componentKind,
	'component-each': componentEachKind,
	listener: listenerKind
};
