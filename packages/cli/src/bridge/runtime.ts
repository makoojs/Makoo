import {
	type createMakoo,
	type Injection,
	isMakooError,
	type MakooError,
	type MakooRuntime
} from '@makoojs/core';
import { connectDevframe } from 'devframe/client';
import {
	type DevEndpoint,
	type InjectionSnapshot,
	type PageRuntimeRow,
	type SerializedDiagnostic,
	type SerializedErrorNode,
	type SerializedMakooError,
	SUBMIT_PAGE_RPC
} from './protocol';

export type CreateMakooFn = typeof createMakoo;

type DevframeClientLike = {
	call(method: string, ...args: unknown[]): Promise<unknown>;
	close?(): void;
	readonly events: {
		on(event: 'connection:status', listener: (status: string) => void): unknown;
	};
	readonly status: string;
};

export type DevframeReporterDeps = {
	/** Test seam: fake the devframe client factory. */
	connect?: (endpoint: DevEndpoint) => Promise<DevframeClientLike>;
	reconnectDelayMs?: number;
};

/** The page-side half of the bridge: accepts whole-table submissions. */
export type PageReporter = {
	close(): void;
	submit(rows: PageRuntimeRow[]): void;
};

type StatusSource<T extends string = string> = {
	readonly status: T;
	subscribe(listener: () => void): () => void;
};

type StatusOf = <T extends string>(source: StatusSource<T>) => T;

type WatchedRuntime = {
	diagnostics: SerializedDiagnostic[];
	// Core cannot enumerate an instance's injections, so applied ones are tracked by name.
	injections: Map<string, Injection>;
};

const DEFAULT_RECONNECT_DELAY_MS = 1000;
const liveReporters = new Set<PageReporter>();
const MAX_DIAGNOSTICS = 5;

/** Closes every reporter created on this page. Test/teardown hook (e.g. SSR runners). */
export function closePageReporters(): void {
	for (const reporter of [...liveReporters]) reporter.close();
}

function connectToBridge(endpoint: DevEndpoint): Promise<DevframeClientLike> {
	// The explicit descriptor skips the __connection.json fetch entirely.
	return connectDevframe({
		authToken: endpoint.token,
		connection: {
			authToken: endpoint.token,
			connectionMeta: {
				backend: 'websocket',
				websocket: `ws://${endpoint.host}:${endpoint.port}/__ws`
			},
			metaBaseUrl: `http://${endpoint.host}:${endpoint.port}/`
		},
		// A static token either works or it does not; never block the page on a prompt.
		otpParam: false,
		simpleAuth: false
	}) as Promise<DevframeClientLike>;
}

/**
 * Page-level reporter: one devframe client per page, whole-table submissions.
 *
 * devframe has no automatic reconnect: on `disconnected` the client is discarded and a new
 * one is created after `reconnectDelayMs`. Every `connected` transition resends the latest
 * table, which is also how a restarted bridge relearns the page. Submissions that arrive
 * while a call is in flight are merged: only the newest pending table is sent next.
 */
export function createDevframeReporter(
	endpoint: DevEndpoint,
	deps: DevframeReporterDeps = {}
): PageReporter {
	const connect = deps.connect ?? connectToBridge;
	const reconnectDelayMs = deps.reconnectDelayMs ?? DEFAULT_RECONNECT_DELAY_MS;

	let client: DevframeClientLike | undefined;
	let closed = false;
	let connected = false;
	// latest has not reached the current client yet.
	let dirty = false;
	let inflight = false;
	let latest: PageRuntimeRow[] | undefined;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;

	const dropClient = (retry: boolean) => {
		const stale = client;
		client = undefined;
		connected = false;
		// The dead call may still settle; clearing now would only re-flush, which is fine.
		inflight = false;
		stale?.close?.();
		if (retry) scheduleRetry();
	};

	const flush = () => {
		if (closed || !connected || inflight || !dirty || !latest || client === undefined) {
			return;
		}
		const target = client;
		const rows = latest;
		dirty = false;
		inflight = true;
		const done = () => {
			// A dropped client's call may still settle; it must not clobber the new
			// client's in-flight state or re-flush over it.
			if (client !== target) return;
			inflight = false;
			flush();
		};
		try {
			void target.call(SUBMIT_PAGE_RPC, rows).then(done, done);
		} catch {
			done();
		}
	};

	const onStatus = (owner: DevframeClientLike, status: string) => {
		if (client !== owner) return;
		if (status === 'connected') {
			connected = true;
			dirty = true;
			flush();
			return;
		}
		// A refused token cannot fix itself by retrying; the page needs a reload anyway.
		if (status === 'unauthorized') dropClient(false);
		if (status === 'disconnected' || status === 'error') dropClient(true);
	};

	const open = async () => {
		let next: DevframeClientLike;
		try {
			next = await connect(endpoint);
		} catch {
			scheduleRetry();
			return;
		}
		if (closed) {
			next.close?.();
			return;
		}
		client = next;
		next.events.on('connection:status', (status) => onStatus(next, status));
		onStatus(next, next.status);
	};

	const scheduleRetry = () => {
		if (closed || retryTimer !== undefined) return;
		retryTimer = setTimeout(() => {
			retryTimer = undefined;
			void open();
		}, reconnectDelayMs);
	};

	void open();

	const reporter: PageReporter = {
		close() {
			closed = true;
			if (retryTimer !== undefined) {
				clearTimeout(retryTimer);
				retryTimer = undefined;
			}
			dropClient(false);
			liveReporters.delete(reporter);
		},
		submit(rows) {
			latest = rows;
			dirty = true;
			flush();
		}
	};
	liveReporters.add(reporter);
	return reporter;
}

/**
 * Wraps `createMakoo` so every Core Instance on the page reports its complete injection
 * table through `reporter`. Pure: no globals, no knowledge of the virtual module.
 */
export function instrument(
	base: CreateMakooFn,
	endpoint: DevEndpoint,
	reporter: PageReporter = createDevframeReporter(endpoint)
): CreateMakooFn {
	let nextRuntimeId = 1;
	const runtimes = new Map<number, WatchedRuntime>();
	// Every status source a snapshot reads is subscribed; sources that leave the table
	// (removed injections, gone children) are released.
	const subscriptions = new Map<StatusSource, () => void>();

	const submit = () => {
		try {
			submitTable();
		} catch (cause) {
			// Instrumentation observes the runtime and must never throw into it or user code.
			console.error(cause);
		}
	};

	const submitTable = () => {
		const seen = new Set<StatusSource>();
		const statusOf: StatusOf = (source) => {
			seen.add(source);
			return source.status;
		};
		const rows = [...runtimes].map(([runtimeId, row]) => ({
			diagnostics: row.diagnostics,
			injections: [...row.injections].map(([name, injection]) =>
				snapshotInjection(name, injection, statusOf)
			),
			runtimeId
		}));
		for (const source of seen) {
			if (!subscriptions.has(source)) subscriptions.set(source, source.subscribe(submit));
		}
		for (const [source, unsubscribe] of subscriptions) {
			if (seen.has(source)) continue;
			unsubscribe();
			subscriptions.delete(source);
		}
		reporter.submit(rows);
	};

	return function instrumentedCreateMakoo(): MakooRuntime {
		const runtime = base();
		const runtimeId = nextRuntimeId++;
		const row: WatchedRuntime = { diagnostics: [], injections: new Map() };
		runtimes.set(runtimeId, row);
		submit();

		runtime.observe((notice) => {
			if (notice.type === 'injection-removed') {
				// The name may already belong to a same-name replacement; drop the row only
				// when it still tracks the injection that actually left.
				if (row.injections.get(notice.name) === notice.injection)
					row.injections.delete(notice.name);
			} else if (notice.type === 'instance-disposed') {
				runtimes.delete(runtimeId);
			} else {
				row.diagnostics.push({
					error: serializeError(notice.error),
					name: notice.name,
					type: 'diagnostic'
				});
				if (row.diagnostics.length > MAX_DIAGNOSTICS) row.diagnostics.shift();
			}
			submit();
		});

		return {
			...runtime,
			apply(declarations) {
				runtime.apply(declarations);
				for (const { kind, name } of declarations) {
					try {
						row.injections.set(
							name,
							kind === 'listener' ? runtime.listener(name) : runtime.injection(name)
						);
					} catch {
						// A status subscriber in this apply's flush may already have removed it.
					}
				}
				submit();
			}
		};
	};
}

function serializeError(error: MakooError): SerializedMakooError;
function serializeError(error: MakooError | undefined): SerializedMakooError | undefined;
function serializeError(error: MakooError | undefined): SerializedMakooError | undefined {
	if (error === undefined) return undefined;
	return { ...serializeErrorNode(error), code: error.code };
}

function serializeErrorNode(
	value: unknown,
	ancestors: ReadonlySet<unknown> = new Set()
): SerializedErrorNode {
	if (value instanceof Error) {
		// User code can build cyclic error graphs (err.cause = err, self-containing aggregates):
		// revisiting an ancestor emits a bounded placeholder instead of recursing forever.
		if (ancestors.has(value))
			return { message: `[circular] ${value.message}`, name: value.name };
		const path: ReadonlySet<unknown> = new Set([...ancestors, value]);
		const node: SerializedErrorNode = { message: value.message, name: value.name };
		if (isMakooError(value)) {
			if (value.category !== undefined) node.category = value.category;
			node.code = value.code;
			if (value.details !== undefined) node.details = value.details;
			if (value.errors !== undefined)
				node.errors = value.errors.map((child) => serializeErrorNode(child, path));
		} else if (value instanceof AggregateError) {
			node.errors = value.errors.map((child) => serializeErrorNode(child, path));
		}
		if (value.cause !== undefined) node.cause = serializeErrorNode(value.cause, path);
		return node;
	}
	return { message: String(value) };
}

function snapshotInjection(
	name: string,
	injection: Injection,
	statusOf: StatusOf
): InjectionSnapshot {
	switch (injection.kind) {
		case 'component':
			return {
				attachedListeners: Object.entries(injection.attachedListeners).flatMap(
					([listenerName, listener]) =>
						listener ? [{ name: listenerName, status: statusOf(listener) }] : []
				),
				kind: 'component',
				lastError: serializeError(injection.lastError),
				name,
				status: statusOf(injection)
			};
		case 'component-each':
			return {
				// Core emits no child-added event: reading children on every submission is
				// what discovers new ones, and reading subscribes them.
				children: injection.children.map((child) => ({
					name: child.name,
					lastError: serializeError(child.lastError),
					status: statusOf(child)
				})),
				kind: 'component-each',
				lastError: serializeError(injection.lastError),
				name,
				status: statusOf(injection)
			};
		case 'listener':
			return {
				kind: 'standalone-listener',
				lastError: serializeError(injection.lastError),
				name,
				status: statusOf(injection)
			};
	}
}
