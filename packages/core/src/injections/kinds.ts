import type { BaseInjection, InjectionKind } from '../runtime/injection';
import { componentKind } from './inject';
import { listenerKind } from './listen';

/**
 * Declaration `kind` → injection definition on the new pipeline. `component-each` still
 * routes to the legacy pipeline until ticket 08.
 */
export const kinds: Record<string, InjectionKind<unknown, BaseInjection>> = {
	component: componentKind,
	listener: listenerKind
};
