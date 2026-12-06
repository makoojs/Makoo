/** Options for `listen()`: an event listener on a host page element. */
export interface ListenerInput {
	/** Listener name, unique within its owning Core Instance or component. */
	name: string;
	/** CSS selector of the listener target; the first match is bound. */
	listenAt: string;
	/** DOM event type, such as `click`. */
	type: string;
	/**
	 * Event handler, called with the listener target as `this`. A throw or rejected promise is
	 * reported as a `MAKOO_LISTENER_CALLBACK_FAILED` diagnostic notice and leaves the listener bound.
	 */
	callback: (this: Element, event: Event) => unknown;
	/** Passed to `addEventListener` as the `capture` option. */
	capture?: boolean;
	/** DOM search budget in milliseconds. Defaults to 15000. */
	timeout?: number;
	/** Recover after the bound host disconnects. Defaults to false. */
	reinject?: boolean;
}

/** A listener declaration created by `listen()`; it does nothing until applied. */
export type ListenerDeclaration = Readonly<ListenerInput & { kind: 'listener' }>;

/**
 * Declares a host listener. Apply it directly for a standalone listener, or put it in a
 * component's `listeners` for an attached listener. Validation happens when it is applied.
 *
 * @example
 * ```ts
 * makoo.apply([listen({ name: 'play', listenAt: 'video', type: 'play', callback: onPlay })]);
 * ```
 */
export function listen(input: ListenerInput): ListenerDeclaration {
	return { ...input, kind: 'listener' };
}
