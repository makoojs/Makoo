import type { MakooError } from '../error/MakooError';
import type { ComponentInjection } from '../injections/inject/inject';
import type { ComponentEachInjection } from '../injections/injectEach/injectEach';
import type { InjectionDeclaration } from '../injections/kinds';
import type { ListenerInjection } from '../injections/listen/listen';

/**
 * An instance-level notice, delivered after the fact it reports has been committed.
 *
 * - `injection-removed`: a top-level injection finished cleanup and left the instance; its
 *   name stops resolving as soon as `remove()` is called, but this notice waits for its
 *   unmount to finish, so notices follow the order teardowns finish. `injection` is the
 *   injection object that left.
 * - `instance-disposed`: {@link MakooRuntime.dispose} finished tearing down every injection,
 *   including ones removed earlier that were still unmounting; `error` is the aggregate
 *   cleanup failure when one or more of them failed.
 * - `diagnostic`: a failure reported outside the caller's control flow: a throwing status
 *   subscriber, event handler or observer handler, or a Child Injection that failed on its own
 *   (its status becomes `failed`); `name` is the owning injection (omitted when there is none),
 *   `child` names the Child Injection the failure belongs to.
 */
export type ObservationNotice =
	| {
			type: 'injection-removed';
			name: string;
			injection: ComponentInjection | ComponentEachInjection | ListenerInjection;
	  }
	| { type: 'instance-disposed'; error?: MakooError }
	| { type: 'diagnostic'; name?: string; child?: string; error: MakooError };

/** Receives instance notices; a throwing handler is reported and does not stop delivery. */
export type ObservationHandler = (notice: ObservationNotice) => void;

/** A Core Instance: owns a set of injections. */
export interface MakooRuntime {
	/**
	 * Registers a batch of injections and starts each of them.
	 *
	 * The batch is checked as a whole first; if any declaration is rejected, nothing in the
	 * batch is registered. Rejected: an empty batch, an unknown `kind`, an invalid `injectAt` or
	 * `listenAt` selector, an attached listener that sets `reinject`, duplicate attached
	 * listener names, or a name already taken in the instance or the batch.
	 *
	 * @throws {@link MakooError} `MAKOO_DECLARATION_INVALID`, `MAKOO_INJECTION_NAME_CONFLICT`,
	 * or `MAKOO_INSTANCE_DISPOSED`.
	 */
	apply(declarations: readonly InjectionDeclaration[]): void;
	/**
	 * Returns the component or Each Injection currently registered under `name`.
	 *
	 * Repeated calls for the same registration return the same object. After that injection is
	 * removed and a new one is applied under the same name, a later call returns a new object.
	 * Narrow with `kind` (`component` vs `component-each`) for `children`.
	 *
	 * @throws {@link MakooError} `MAKOO_INJECTION_NOT_FOUND` when no component or Each Injection
	 * has that name, or `MAKOO_INSTANCE_DISPOSED` after {@link MakooRuntime.dispose}.
	 */
	injection(name: string): ComponentInjection | ComponentEachInjection;
	/**
	 * Returns the standalone listener currently registered under `name`.
	 *
	 * Repeated calls for the same registration return the same object. After that listener is
	 * removed and a new one is applied under the same name, a later call returns a new object.
	 *
	 * @throws {@link MakooError} `MAKOO_INJECTION_NOT_FOUND` when no standalone listener has
	 * that name, or `MAKOO_INSTANCE_DISPOSED` after {@link MakooRuntime.dispose}.
	 */
	listener(name: string): ListenerInjection;
	/**
	 * Subscribes to instance notices.
	 *
	 * @returns A function that ends the subscription.
	 * @throws {@link MakooError} `MAKOO_INSTANCE_DISPOSED` after {@link MakooRuntime.dispose}.
	 */
	observe(handler: ObservationHandler): () => void;
	/**
	 * Closes the instance and starts removing every injection, in registration order, in one
	 * outermost operation. `injection-removed` notices follow the order teardowns settle;
	 * `instance-disposed` arrives after every removal settles. Cleanup failures are reported via
	 * `console.error` and the notice's `error` (`MAKOO_INSTANCE_CLEANUP_FAILED`). Idempotent once
	 * disposed.
	 */
	dispose(): void;
}
