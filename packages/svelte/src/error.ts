import { defineMakooErrors, type MakooErrorsFor, type MakooErrorTable } from '@makoojs/core';

const svelteErrorTable = {
	MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT: {
		category: 'configuration',
		message: () =>
			'Makoo hooks must be called inside a component tree mounted by the Makoo Svelte adapter'
	}
} satisfies MakooErrorTable;

/** The Svelte adapter error table: each code's category and message defined exactly once. */
export const svelteErrors = defineMakooErrors(svelteErrorTable);

export type SvelteErrorCode = Extract<keyof typeof svelteErrorTable, string>;

/** A `MakooError` narrowed by Svelte adapter code; `details` follows the code. */
export type SvelteError<C extends SvelteErrorCode = SvelteErrorCode> = MakooErrorsFor<
	typeof svelteErrorTable,
	C
>;
