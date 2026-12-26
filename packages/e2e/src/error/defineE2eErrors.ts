import { type FailureStage, StageError } from './StageError.ts';

type ErrorRow<Details> = {
	readonly stage?: FailureStage;
	readonly message: (details: Details) => string;
};

/** The constraint every `@makoojs/e2e` error table satisfies. */
export type E2eErrorTable = Record<string, ErrorRow<never>>;

type DetailsOf<Row> = Row extends { readonly message: infer M }
	? M extends (...args: never[]) => string
		? Parameters<M>[0]
		: never
	: never;

type StageOf<Row> = Row extends { readonly stage: infer S extends FailureStage } ? S : FailureStage;

type StageInput<Row> = Row extends { readonly stage: FailureStage }
	? { readonly stage?: never }
	: { readonly stage: FailureStage };

type DetailsInput<Row> = [DetailsOf<Row>] extends [undefined]
	? { readonly details?: undefined }
	: { readonly details: DetailsOf<Row> };

/**
 * Creation takes a single input object: `details`, optional `cause`, and `stage` (required only
 * for rows whose stage is determined by the caller). Fixed-stage rows forbid overriding `stage`.
 */
type CreateInput<Row> = { readonly cause?: unknown } & StageInput<Row> & DetailsInput<Row>;

type CreateArgs<Row> = Row extends { readonly stage: FailureStage }
	? [DetailsOf<Row>] extends [undefined]
		? [input?: CreateInput<Row>]
		: [input: CreateInput<Row>]
	: [input: CreateInput<Row>];

type StageErrorFor<Code extends string, Stage extends FailureStage, Details> = StageError & {
	readonly code: Code;
	readonly stage: Stage;
	readonly details: Details;
};

/**
 * The `StageError` union over a table's codes, discriminated by `code`; `stage` and `details`
 * follow the code. Indexing with a single code gives that code's exact shape.
 */
export type E2eErrorsFor<
	Table,
	Code extends Extract<keyof Table, string> = Extract<keyof Table, string>
> = {
	[K in Extract<keyof Table, string>]: StageErrorFor<K, StageOf<Table[K]>, DetailsOf<Table[K]>>;
}[Code];

/**
 * Defines `@makoojs/e2e`'s error table: each row pins a code's message (and optional fixed stage)
 * once. `create` covers every code including caller-staged shared primitives; `createArtifact`
 * and `createInstall` narrow call sites to their corresponding `FailureStage` at compile time.
 */
export function defineE2eErrors<Table extends E2eErrorTable>(table: Table) {
	type Code = Extract<keyof Table, string>;
	type Stage<C extends Code> = StageOf<Table[C]>;
	type Details<C extends Code> = DetailsOf<Table[C]>;
	type Created<C extends Code> = StageErrorFor<C, Stage<C>, Details<C>>;

	function create<C extends Code>(code: C, ...args: CreateArgs<Table[C]>): Created<C> {
		const row = table[code] as unknown as {
			stage?: FailureStage;
			message: (d: unknown) => string;
		};
		const input = args[0] as
			| { stage?: FailureStage; details?: unknown; cause?: unknown }
			| undefined;
		const details = input?.details;
		return new StageError(row.message(details), {
			stage: (row.stage ?? input?.stage) as FailureStage,
			code,
			details,
			cause: input?.cause
		}) as Created<C>;
	}

	type CodesIn<TargetStage extends FailureStage> = {
		[C in Code]: Table[C] extends { readonly stage: TargetStage } ? C : never;
	}[Code];

	const createArtifact = create as <C extends CodesIn<'artifact'>>(
		code: C,
		...args: CreateArgs<Table[C]>
	) => Created<C>;

	const createInstall = create as <C extends CodesIn<'install'>>(
		code: C,
		...args: CreateArgs<Table[C]>
	) => Created<C>;

	return { create, createArtifact, createInstall };
}
