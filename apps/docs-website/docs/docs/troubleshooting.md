---
description: Diagnose common issues with script installation, injection status, listener callbacks, and cleanup failures.
---

# Troubleshooting

When a script does not behave as expected, verify the dev server, script installation, and `@match` URL pattern first, then inspect the injection object's `status`, `lastError`, and the browser console.

## Read Injection Errors

Subscribe to an injection object in your browser entry to log status transitions and errors:

```ts
const panel = core.injection('panel');
const unsubscribe = panel.subscribe(() => {
  console.log('panel:', panel.status, panel.lastError);
});
```

To catch exceptions thrown inside event handlers or status subscribers, subscribe to instance observation notices:

```ts
const unsubscribeDiagnostics = core.observe((notice) => {
  if (notice.type === 'diagnostic') console.error(notice.error);
});
```

Call the returned unsubscribe functions once you finish debugging. Execution and cleanup errors are also logged to the browser console; expand `MakooError` to inspect `cause` and the aggregated child errors in `errors`. For all error codes, see the [Errors API](../api/errors.md).

## The Development Server Did Not Start

Check the first error printed in the terminal: verify that dependencies are installed, the `entry` file exists, and the command is running from your project root. If the port is already in use, pick another port or stop the conflicting process.

`makooDev()` uses a dedicated bridge port (`9999` by default) separate from Vite. If that port is occupied, Vite continues serving your script, but the terminal cannot display live injection status; configure a different port with `makooDev({ port: 9998 })`.

## The Install Page Opened, but the Page Has No Component

The local install URL only registers the userscript with your script manager. After installing and enabling the script, navigate to a target URL matched by `@match` to see your component. If you updated `@match`, make sure the script header in your script manager reflects the change.

## The Script Did Not Run

- Open your script manager's extension popup and verify that the script is enabled and active on the current tab.
- Check the browser console for module load errors or uncaught exceptions thrown in your entry.
- During development, confirm that `pnpm dev` is still running in your terminal.

## `apply()` Throws an Error

When `apply()` detects a configuration error (such as duplicate names, invalid CSS selectors, or malformed declaration objects), it throws synchronously and starts none of the declarations in that batch.

If `inject()` or `injectEach()` throws `MAKOO_ADAPTER_UNRESOLVED` at the call site (before `core.apply()` runs), inspect `error.details.status`:

- `untagged`: the component has no build-time tag at its definition site. Export the component directly from its defining module, or pass `adapter` explicitly (Svelte components are not tagged at build time and always require `adapter: svelteAdapter`).
- `ambiguous`: multiple framework tags were detected in the same module. Split the components into separate modules or pass `adapter` explicitly. If the project uses both React and Preact, this is caused by the JSX configuration and cannot be fixed by passing an explicit `adapter`; see [Using React and Preact Together](./configuration.md#using-react-and-preact-together).
- `not-installed`: install the missing adapter package named in `details.package`.

See [How Adapters Are Resolved](./concepts.md#how-adapters-are-resolved).

## The Component Did Not Appear

Inspect `status` and `lastError` on the injection object:

- `waiting`: no element matching `injectAt` has been found yet, or the adapter's `mount()` Promise is still pending. Test your selector in the browser console with `document.querySelector('your injectAt')`.
- `failed` with `MAKOO_TARGET_WAIT_TIMEOUT`: the target element did not appear before `timeout` elapsed. Check `injectAt` or increase `timeout`.
- `failed` with `MAKOO_MOUNT_FAILED`: the component threw while mounting. Inspect `lastError.cause` for the underlying component exception.
- `failed` with `MAKOO_ATTACHED_LISTENER_FAILED`: an attached listener timed out or failed, stopping the owning component. Check `lastError` for details.
- `mounted`: the component is mounted in the DOM. Check whether host page CSS hides or overlaps the element, and verify that the component container sits inside the expected host target.
- In an Each Injection, a failed Child stays in `children` while its host element remains in the DOM (inspect `lastError` on that Child directly) and does not emit an instance `diagnostic` notice.

If the error code is `MAKOO_INJECTION_CLEANUP_FAILED`, cleanup failed and individual cleanup errors are listed in `lastError.errors`.

## The Component Disappeared After Mounting

When a mount target or component container is removed from the DOM, an injection without `reinject` enters `failed` with `MAKOO_TARGET_DETACHED`. Set `reinject: true` on the declaration if the host page replaces nodes dynamically; see [Handle Node Replacement](./reinject.md).

While cleaning up an old mount during `reinject` recovery, `status` stays `waiting`; while stopping via `stop()`, `remove()`, or `dispose()`, `status` stays `stopping` until async cleanup finishes. If `status` remains stuck in either state, check whether a custom adapter's `unmount()` Promise or cleanup callback never resolved.

## The Listener Did Not Fire

- `waiting`: no element matching `listenAt` has appeared yet.
- `failed` with `MAKOO_TARGET_WAIT_TIMEOUT`: the listener target did not appear within the wait timeout.
- `failed` with `MAKOO_TARGET_DETACHED`: the listener target was removed from the DOM without `reinject: true`.
- `bound` but the callback never runs: verify that the event fires on the target element or one of its descendants; if the host page calls `stopPropagation()`, try setting `capture: true` on `listen()`.
- The callback ran and threw an error: check the console for `MAKOO_LISTENER_CALLBACK_FAILED`. The listener remains bound and callback errors are not written to `lastError`.

Note that attached listeners only begin searching for their targets after the owning component finishes mounting; they are not bound while the component is `waiting`.

## A Component Hook Throws

- `MAKOO_ATTACHED_LISTENER_NOT_FOUND`: `useAttachedListener(name)` was called inside an Each Child Injection, or `name` is not declared in the current component's `listeners`.
- `MAKOO_INJECTION_NOT_FOUND`: `useListener(name)` only looks up standalone listeners; passing an unknown name or an attached listener's name throws this error.
- Calling a hook outside a Makoo-mounted component or outside component initialization throws a framework-specific context error; see [Error Categories and Handling](./errors.md).

## The Component Is Skipped on the Same Element After Cleanup Fails

When cleanup fails (`MAKOO_INJECTION_CLEANUP_FAILED`), Core cannot guarantee that old components, containers, or listeners were cleanly removed, so it places a **residue lock** on the affected DOM elements to prevent overlapping mounts.

After fixing the underlying cleanup bug, `start()` can be called, but locked elements are skipped. Residue locks are scoped per injection name (removing and re-applying an injection under the same name preserves the lock, whereas a different name is unaffected). Reload the page or create a new Core instance to clear residue locks.

## The Component or Callback Runs Twice

- Make sure only one copy of the script is enabled in your script manager (disable the `server:...` dev script when testing a production build).
- Confirm that `createMakoo()` and `apply()` execute only once in your entry module.
- If you added a custom `import.meta.hot.accept()` boundary in the module that creates your Core instance, call `core.dispose()` inside `import.meta.hot.dispose()`; see [Hot Updates](./hmr.md).

## GM APIs Are Unavailable

Import `@makoojs/cli/monkey` in browser modules, never in `vite.config.ts`. If a GM API works in `pnpm dev` (which declares `@grant *`) but fails in your production build, check that the generated `.user.js` header includes the required `@grant` entry.

## Preview Shows Old Content

`makoo preview` serves existing build output without recompiling source files. Run `pnpm build` before `pnpm preview`, make sure both use the same `outDir`, and reinstall the updated script in your script manager.

## Next Steps

- [Local Development](./development.md): inspect live injection status and diagnostics in the terminal.
- [Handle Node Replacement](./reinject.md): configure automatic recovery when targets are replaced.
- [Read Injection Status](./status.md): subscribe to `status`, `lastError`, and listener status.
