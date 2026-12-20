import { defineMakooErrors, type MakooErrorsFor, type MakooErrorTable } from '@makoojs/core';

const preactErrorTable = {
	// configuration：hook 调用环境错误，抛出
	MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT: {
		category: 'configuration',
		message: () =>
			'Makoo hooks must be called inside a component tree mounted by the Makoo Preact adapter'
	}
} satisfies MakooErrorTable;

/** The Preact adapter error table: each code's category and message defined exactly once. */
export const preactErrors = defineMakooErrors(preactErrorTable);

export type PreactErrorCode = Extract<keyof typeof preactErrorTable, string>;

/** A `MakooError` narrowed by Preact adapter code; `details` follows the code. */
export type PreactError<C extends PreactErrorCode = PreactErrorCode> = MakooErrorsFor<
	typeof preactErrorTable,
	C
>;
