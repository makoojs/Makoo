export type FailureStage =
	| 'artifact'
	| 'launch'
	| 'permission'
	| 'install'
	| 'injection-timeout'
	| 'assertion'
	| 'teardown';

type StageErrorOptions = {
	readonly stage: FailureStage;
	readonly code: string;
	readonly cause?: unknown;
	readonly details?: unknown;
};

const stageErrorMark = Symbol.for('makoo.e2e.error');

/** The error type `@makoojs/e2e` throws; match on `stage` and `code`, not on `message`. */
export class StageError extends Error {
	readonly stage: FailureStage;
	readonly code: string;
	/** Structured, serializable context for the code; set when created through an error table. */
	declare readonly details?: unknown;

	constructor(message: string, options: StageErrorOptions) {
		super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
		this.name = 'StageError';
		this.stage = options.stage;
		this.code = options.code;
		if (options.details !== undefined) this.details = options.details;
		Object.defineProperty(this, stageErrorMark, { value: true });
	}
}

/** Whether the value carries the `@makoojs/e2e` error mark; reliable across module boundaries. */
export function isStageError(value: unknown): value is StageError {
	return (
		typeof value === 'object' &&
		value !== null &&
		(value as Record<symbol, unknown>)[stageErrorMark] === true
	);
}
