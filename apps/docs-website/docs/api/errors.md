# Errors

All errors thrown or reported by Makoo are instances of `MakooError`. Every error has a `code` string, used to tell error kinds apart in code. For when errors occur and how to handle them, see [Error Categories and Handling](../docs/errors.md).

## `MakooError` {#makooerror}

```ts
class MakooError extends Error {
  readonly code: string;
  readonly category?: ErrorCategory;
  readonly details?: unknown;
  readonly errors?: readonly unknown[];
  constructor(message: string, options: { code: string; ... });
}
```

| Field | Description |
| --- | --- |
| `name` | `'MakooError'` |
| `message` | Says what Makoo was doing and to what, for example `Failed to mount "panel"` |
| `code` | Error code; see the tables below |
| `category` | Which delivery channel the error belongs to: `'configuration'`, `'control'`, `'execution'`, `'cleanup'`, or `'callback'` |
| `details` | Structured context for the code, such as `{ name, selector, timeout }` for a wait timeout; its shape follows the code |
| `errors` | For aggregate codes, the collected child errors; see [Aggregate Errors](#aggregate-errors) for ordering |
| `cause` | The wrapped underlying error, such as a value thrown by an adapter or event handler. Problems Makoo detects itself, such as timeouts and target invalidation, have no `cause` |

Expand the error object in the browser console and follow `cause` to find the original code location.

```ts
import { isMakooError } from '@makoojs/core';

try {
  core.injection('panel').start();
} catch (error) {
  if (isMakooError(error) && error.code === 'MAKOO_INJECTION_REMOVED') {
    console.warn('panel was removed; apply it again before starting');
  }
}
```

## `isMakooError()` {#ismakooerror}

```ts
function isMakooError(value: unknown): value is MakooError;
```

Returns whether the value carries the Makoo error mark. This is deliberate duck typing, not strict instance validation. Prefer it over `instanceof MakooError` in userscripts: bundlers can duplicate the class across chunks or plugins, and the mark check is reliable across copies, while `instanceof` is not.

## Aggregate Errors

There is no separate aggregate error class. Codes marked as aggregate in the tables below carry their child errors in the `errors` field, and their `message` appends one line per direct child error.

- In `MAKOO_INJECTION_CLEANUP_FAILED`, if this wind-down was caused by an execution failure, that execution error comes first in `errors`, followed by the errors of each cleanup step in the order Core collected them. Cleanup errors of attached listeners, and of Child Injections torn down by the group's own teardown, are merged in here too; a Child that failed on its own is not merged — it keeps the error on itself and remains in `children` until its element disconnects or the group stops.
- The `errors` of `MAKOO_INSTANCE_CLEANUP_FAILED` collect every failure produced by injections tearing down during this disposal (typically `MAKOO_INJECTION_CLEANUP_FAILED`, or `MAKOO_MOUNT_FAILED` if an in-flight mount rejected without cleanup errors during `dispose()`), at most two levels deep. Failures that had already settled before `dispose()` was called are consumed by removal and not re-aggregated.

## Error Categories

`ErrorCategory` classifies how an error reaches you:

| Category | How it reaches you |
| --- | --- |
| `configuration` | Invalid input or calling context, detected before any work starts; thrown synchronously. For `apply()`, nothing in the batch starts |
| `control` | Thrown synchronously; the current state doesn't allow this call |
| `execution` | Ends one round; written to `lastError`, status becomes `failed` |
| `cleanup` | A cleanup step failed; aggregated into `lastError` or the `instance-disposed` notice, and the affected elements receive a residue lock |
| `callback` | Only reported to the console and as a `diagnostic` notice; never changes status or `lastError` |

## Core Error Codes

All core error codes are strings with the `MAKOO_` prefix. Compare against the string literal, for example `error.code === 'MAKOO_TARGET_WAIT_TIMEOUT'`. The typed shapes (`CoreError`, `VueError`, `ReactError`, `PreactError`, `SvelteError`) narrow `details` by code when you need them.

### Configuration Errors

Thrown synchronously by `inject()`, `injectEach()`, or `apply()`; for `apply()`, none of the declarations in the same batch start.

| Code | `details` | Meaning |
| --- | --- | --- |
| `MAKOO_ADAPTER_UNRESOLVED` | `{ name, status: 'untagged' }` \| `{ name, status: 'ambiguous', frameworks, file }` \| `{ name, status: 'not-installed', framework, package, file }` | `inject()` or `injectEach()` omitted `adapter` and `makoo()` could not resolve one for the component |
| `MAKOO_DECLARATION_INVALID` | `{ reason }` | `apply()` received an empty array, an entry has an unknown `kind`, a selector is invalid, or an attached listener sets `reinject` |
| `MAKOO_INJECTION_NAME_CONFLICT` | `{ name, at? }` | Duplicate injection name, or duplicate attached listener names within the same component (`at` locates the entry) |

### Control Errors

The current status or context doesn't allow this call; thrown synchronously.

| Code | `details` | Meaning |
| --- | --- | --- |
| `MAKOO_ATTACHED_LISTENER_NOT_FOUND` | `{ name, listener }` | `useAttachedListener()` found no attached listener with that name, or was called inside an Each Child |
| `MAKOO_CALL_INSIDE_SCOPE_CALLBACK` | `{ call }` | `apply()`, `start()`, `stop()`, `remove()`, or `dispose()` was called synchronously inside a mount, unmount, or cleanup |
| `MAKOO_INJECTION_NOT_FOUND` | `{ name }` | The name doesn't exist, or it belongs to the other kind of injection: `injection()` found a standalone listener, or `listener()` found a component or an Each Injection |
| `MAKOO_INJECTION_REMOVED` | `{ name }` | The injection has been removed and can't be started again |
| `MAKOO_INSTANCE_DISPOSED` | none | The Core instance has been disposed |

### Execution Failures

Ends one round, is written to `lastError`, and the status becomes `failed`. For a top-level injection, you can `start()` again afterwards; a failed Child Injection keeps its error on itself and remains in `children` until its element disconnects or the group stops.

| Code | `details` | Meaning |
| --- | --- | --- |
| `MAKOO_TARGET_WAIT_TIMEOUT` | `{ name, selector, timeout, lockedSkipped? }` | The mount target or listener target was not found within `timeout`; `lockedSkipped` counts matching elements skipped because of residue locks |
| `MAKOO_TARGET_DETACHED` | `{ name, selector }` | The mount target, component container, or listener target became invalid, and `reinject` is not enabled |
| `MAKOO_MOUNT_FAILED` | `{ name }` | The adapter rejected or threw while mounting; the original error is in `cause` |
| `MAKOO_LISTENER_BIND_FAILED` | `{ name }` | Binding the event threw |
| `MAKOO_ATTACHED_LISTENER_FAILED` | `{ name, listener }` | An attached listener failure ended the owning component; the child error is in `cause` |

The first two codes only exist for `inject()` and `listen()`: an Each Injection has no wait timeout, and an element leaving the page retires its Child normally instead of failing with `MAKOO_TARGET_DETACHED`.

### Cleanup Failures

Core can't confirm that all resources were released. The affected elements receive a residue lock: later `start()` calls are still allowed but skip those elements. Locks live on the Core instance, keyed by injection name (an attached listener's lock is keyed under its component): they survive `remove()`, and a same-named injection applied later inherits them. Creating a new Core instance or reloading the page clears them.

| Code | `details` | Meaning |
| --- | --- | --- |
| `MAKOO_UNMOUNT_FAILED` | `{ name }` | The adapter rejected or threw while unmounting |
| `MAKOO_CONTAINER_REMOVE_FAILED` | `{ name }` | Removing the component container failed |
| `MAKOO_LISTENER_UNBIND_FAILED` | `{ name }` | Unbinding the event failed |
| `MAKOO_MOUNT_CLEANUP_FAILED` | `{ name }`, aggregate | For the adapter contract: thrown when the adapter also fails to release resources after a mount failure. Core merges its `errors` into the wind-down; with a non-empty `errors`, what you see in `lastError` is `MAKOO_INJECTION_CLEANUP_FAILED` — an empty `errors` means nothing was left unconfirmed, so the round ends as a plain `MAKOO_MOUNT_FAILED` without a residue lock. See [Adapter Contract](./adapters.md#mount-failure) |
| `MAKOO_INJECTION_CLEANUP_FAILED` | `{ name }`, aggregate | Summary of one wind-down of one injection |
| `MAKOO_INSTANCE_CLEANUP_FAILED` | none, aggregate | Summary of `dispose()`; reported through the `instance-disposed` notice's `error` and the console |

### Callback Errors

User code called by Makoo threw; only reported to the console and as a `diagnostic` notice, without changing status or `lastError`.

| Code | `details` | Meaning |
| --- | --- | --- |
| `MAKOO_LISTENER_CALLBACK_FAILED` | `{ name }` | An event handler threw or returned a rejected Promise |
| `MAKOO_STATE_SUBSCRIBER_FAILED` | `{ owner }` | A status subscriber threw |
| `MAKOO_INSTANCE_OBSERVER_FAILED` | none | An `observe()` callback threw; one that throws while handling a `diagnostic` notice is only printed, to avoid recursion |

## Framework Adapter Error Codes

The framework adapters define their own codes with the same machinery. For the throwing sites, see [Vue API](./vue.md), [React API](./react.md), [Preact API](./preact.md), and [Svelte API](./svelte.md).

| Code | Package | Meaning |
| --- | --- | --- |
| `MAKOO_VUE_HOOK_OUTSIDE_COMPONENT` | `@makoojs/vue` | A Makoo composable couldn't access the adapter's injection context, for example when called in a Vue app not mounted by Makoo |
| `MAKOO_VUE_HOOK_OUTSIDE_SCOPE` | `@makoojs/vue` | The injection context is available but there is no active effect scope |
| `MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED` | `@makoojs/vue` | `app.mount()` threw and Vue cannot unmount the partly built tree; the element is residue-locked as a result |
| `MAKOO_REACT_HOOK_OUTSIDE_COMPONENT` | `@makoojs/react` | A Makoo hook was called in a component outside a React tree mounted by Makoo |
| `MAKOO_PREACT_HOOK_OUTSIDE_COMPONENT` | `@makoojs/preact` | A Makoo hook was called in a component outside a Preact tree mounted by Makoo |
| `MAKOO_SVELTE_HOOK_OUTSIDE_COMPONENT` | `@makoojs/svelte` | A Makoo hook was called in a component outside a Svelte tree mounted by Makoo |

`MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED` is a `cleanup` error; the rest are `configuration` errors. None of them carries `details`.

## CLI Error Codes

`makooDev()` validates its options when called and throws these synchronously as `configuration` errors. The CLI's error table is internal; the codes are documented here for reference.

| Code | `details` | Meaning |
| --- | --- | --- |
| `MAKOO_DEV_PORT_INVALID` | `{ port }` | `port` is not an integer from 1 to 65535 |
| `MAKOO_DEV_HOST_INVALID` | `{ host }` | `host` is neither `'localhost'` nor an IPv4/IPv6 literal |

## Error Tables and Typed Errors

Each package defines its error codes exactly once in an error table, exported as `coreErrors`, `vueErrors`, `reactErrors`, `preactErrors`, and `svelteErrors`. The accompanying generic types narrow a `MakooError` by code, including the shape of `details`:

```ts
import type { CoreError } from '@makoojs/core';

function describe(error: CoreError<'MAKOO_TARGET_WAIT_TIMEOUT'>) {
  return error.details.selector; // typed as string
}
```

- `CoreErrorCode`, `VueErrorCode`, `ReactErrorCode`, `PreactErrorCode`, `SvelteErrorCode`: union types of each package's codes.
- `CoreError<C>`, `VueError<C>`, `ReactError<C>`, `PreactError<C>`, `SvelteError<C>`: a `MakooError` narrowed to code `C` with its exact `details`; without a type argument, a union over all codes of that package.
- `defineMakooErrors()`, `MakooErrorTable`, `MakooErrorsFor`: the factory and companion types behind those tables, exported for adapter authors who want their own typed error table; see [Adapter Contract](./adapters.md).
