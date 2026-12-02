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

type StateView<T> = {
	getSnapshot(): Readonly<T>;
	subscribe(listener: () => void): () => void;
};

type SnapshotOf = <T>(handle: StateView<T>) => Readonly<T>;

type WatchedRuntime = {
	diagnostics: SerializedDiagnostic[];
	// Core cannot enumerate an instance's injections, so applied ones are tracked by name.
	injections: Map<string, Injection>;
};

const DEFAULT_RECONNECT_DELAY_MS = 1000;
// Flattened injection/listener objects are their own status sources: one stable adapter
// per object keeps subscription tracking on the same handle identity across submissions.
const statusViews = new WeakMap<object, StateView<unknown>>();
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
	// Subscriptions follow the table: every status handle a snapshot reads is subscribed,
	// and handles that drop out of the table (removed injections, gone children) are released.
	const subscriptions = new Map<StateView<unknown>, () => void>();

	const submit = () => {
		const seen = new Set<StateView<unknown>>();
		const snapshotOf: SnapshotOf = (handle) => {
			seen.add(handle);
			return handle.getSnapshot();
		};
		const rows = [...runtimes].map(([runtimeId, row]) => ({
			diagnostics: row.diagnostics,
			injections: [...row.injections].map(([name, injection]) =>
				snapshotInjection(name, injection, snapshotOf)
			),
			runtimeId
		}));
		for (const handle of seen) {
			if (!subscriptions.has(handle)) subscriptions.set(handle, handle.subscribe(submit));
		}
		for (const [handle, unsubscribe] of subscriptions) {
			if (seen.has(handle)) continue;
			unsubscribe();
			subscriptions.delete(handle);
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
						// An earlier mount in the same batch may have already removed this injection.
					}
				}
				submit();
			}
		};
	};
}

function statusView<T>(source: {
	readonly status: T;
	subscribe(fn: () => void): () => void;
}): StateView<T> {
	let view = statusViews.get(source) as StateView<T> | undefined;
	if (!view) {
		view = {
			getSnapshot: () => source.status,
			subscribe: (notify: () => void) => source.subscribe(notify)
		};
		statusViews.set(source, view);
	}
	return view;
}

function serializeError(error: MakooError): SerializedMakooError;
function serializeError(error: MakooError | undefined): SerializedMakooError | undefined;
function serializeError(error: MakooError | undefined): SerializedMakooError | undefined {
	if (error === undefined) return undefined;
	return { ...serializeErrorNode(error), code: error.code };
}

function serializeErrorNode(value: unknown): SerializedErrorNode {
	if (value instanceof Error) {
		const node: SerializedErrorNode = { message: value.message, name: value.name };
		if (isMakooError(value)) {
			if (value.category !== undefined) node.category = value.category;
			node.code = value.code;
			if (value.details !== undefined) node.details = value.details;
			if (value.errors !== undefined) node.errors = value.errors.map(serializeErrorNode);
		} else if (value instanceof AggregateError) {
			node.errors = value.errors.map(serializeErrorNode);
		}
		if (value.cause !== undefined) node.cause = serializeErrorNode(value.cause);
		return node;
	}
	return { message: String(value) };
}

function snapshotInjection(
	name: string,
	injection: Injection,
	snapshotOf: SnapshotOf
): InjectionSnapshot {
	switch (injection.kind) {
		case 'component':
			return {
				attachedListeners: Object.entries(injection.attachedListeners).flatMap(
					([listenerName, view]) =>
						view ? [{ name: listenerName, status: snapshotOf(statusView(view)) }] : []
				),
				kind: 'component',
				lastError: serializeError(injection.lastError),
				name,
				status: snapshotOf(statusView(injection))
			};
		case 'component-each':
			return {
				// Core emits no child-added event: reading children on every submission is
				// what discovers new ones, and reading subscribes them.
				children: injection.children.map((child) => ({
					lastError: serializeError(child.lastError),
					status: snapshotOf(statusView(child))
				})),
				kind: 'component-each',
				lastError: serializeError(injection.lastError),
				name,
				status: snapshotOf(statusView(injection))
			};
		case 'listener':
			return {
				kind: 'standalone-listener',
				lastError: serializeError(injection.lastError),
				name,
				status: snapshotOf(statusView(injection))
			};
	}
}
