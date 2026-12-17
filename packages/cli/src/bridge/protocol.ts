import type {
	ChildStatus,
	ComponentEachStatus,
	ComponentStatus,
	ListenerStatus
} from '@makoojs/core';

/** Transport endpoint handed to the page runtime; token travels in the ws query. */
export type DevEndpoint = {
	host: string;
	port: number;
	token: string;
};

/** One node of a serialized error tree: an error, a cause link, or an aggregate child. */
export type SerializedErrorNode = {
	code?: string;
	category?: string;
	message: string;
	name?: string;
	details?: unknown;
	cause?: SerializedErrorNode;
	errors?: SerializedErrorNode[];
};

export type SerializedMakooError = SerializedErrorNode & { code: string };

export type AttachedListenerSnapshot = {
	name: string;
	status: ListenerStatus;
};

/** One Child Injection under an Each Injection, in the order of the Each's `children`. */
export type ChildSnapshot = {
	name: string;
	status: ChildStatus;
	lastError?: SerializedMakooError;
};

export type InjectionSnapshot =
	| {
			name: string;
			kind: 'component';
			status: ComponentStatus;
			lastError?: SerializedMakooError;
			attachedListeners: AttachedListenerSnapshot[];
	  }
	| {
			name: string;
			kind: 'component-each';
			status: ComponentEachStatus;
			lastError?: SerializedMakooError;
			children: ChildSnapshot[];
	  }
	| {
			name: string;
			kind: 'standalone-listener';
			status: ListenerStatus;
			lastError?: SerializedMakooError;
	  };

export type SerializedDiagnostic = {
	type: 'diagnostic';
	name?: string;
	error: SerializedMakooError;
};

/** One Core instance's complete row inside a page submission. */
export type PageRuntimeRow = {
	runtimeId: number;
	injections: InjectionSnapshot[];
	diagnostics: SerializedDiagnostic[];
};

export const SUBMIT_PAGE_RPC = 'makoo:submit-page';

declare module 'devframe' {
	interface DevframeRpcServerFunctions {
		'makoo:submit-page': (rows: PageRuntimeRow[]) => Promise<void>;
	}
}
