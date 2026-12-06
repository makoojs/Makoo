export type { AdapterMountParams, MountAdapter, MountedInjection } from './adapter/types';
export { type CoreError, type CoreErrorCode, coreErrors } from './error/coreErrors';
export {
	defineMakooErrors,
	type MakooErrorsFor,
	type MakooErrorTable
} from './error/defineMakooErrors';
export { type ErrorCategory, isMakooError, MakooError } from './error/MakooError';
export type {
	ComponentDeclaration,
	ComponentInput
} from './injections/inject/declaration';
export { inject } from './injections/inject/declaration';
export type {
	ComponentInjection,
	ComponentStatus,
	ListenerView
} from './injections/inject/inject';
export type {
	ComponentEachDeclaration,
	ComponentEachInput
} from './injections/injectEach/declaration';
export { injectEach } from './injections/injectEach/declaration';
export type {
	ChildInjection,
	ChildStatus,
	ComponentEachInjection,
	ComponentEachStatus
} from './injections/injectEach/injectEach';
export type { Injection, InjectionDeclaration } from './injections/kinds';
export type {
	ListenerDeclaration,
	ListenerInput
} from './injections/listen/declaration';
export { listen } from './injections/listen/declaration';
export type {
	ListenerInjection,
	ListenerStatus
} from './injections/listen/listen';
export { createMakoo } from './instance/createMakoo';
export type {
	MakooRuntime,
	ObservationHandler,
	ObservationNotice
} from './instance/types';
