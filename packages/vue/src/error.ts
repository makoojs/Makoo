import { defineMakooErrors, type MakooErrorsFor, type MakooErrorTable } from '@makoojs/core';

const vueErrorTable = {
	// configuration：hook 调用环境错误，抛出
	MAKOO_VUE_HOOK_OUTSIDE_COMPONENT: {
		category: 'configuration',
		message: () =>
			'Makoo composables must be called inside a component mounted by the Makoo Vue adapter'
	},
	MAKOO_VUE_HOOK_OUTSIDE_SCOPE: {
		category: 'configuration',
		message: () => 'Makoo composables must be called inside a component setup or effect scope'
	}
} satisfies MakooErrorTable;

/** The Vue adapter error table: each code's category and message defined exactly once. */
export const vueErrors = defineMakooErrors(vueErrorTable);

export type VueErrorCode = Extract<keyof typeof vueErrorTable, string>;

/** A `MakooError` narrowed by Vue adapter code; `details` follows the code. */
export type VueError<C extends VueErrorCode = VueErrorCode> = MakooErrorsFor<
	typeof vueErrorTable,
	C
>;
