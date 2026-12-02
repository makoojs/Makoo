import type { BaseInjection, InjectionKind } from '../runtime/injection';
import { componentKind } from './inject';
import { componentEachKind } from './injectEach';
import { listenerKind } from './listen';

/** Declaration `kind` → injection definition on the unified pipeline. */
export const kinds: Record<string, InjectionKind<unknown, BaseInjection>> = {
	component: componentKind,
	'component-each': componentEachKind,
	listener: listenerKind
};
