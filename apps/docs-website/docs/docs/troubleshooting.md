---
description: Diagnose problems with script installation, injection status, listener errors, and cleanup failures.
---

# Troubleshooting

When a script does not work as expected, first check the development server, script installation, and URL matching. Then check injection status and the browser console.

## Read Injection Errors

Subscribe to an injection object in the browser entry to view its current status and error:

```ts
const panel = core.injection('panel');
const unsubscribe = panel.subscribe(() => {
  console.log('panel:', panel.status, panel.lastError);
});
```

To inspect callback diagnostics, subscribe to instance notices:

```ts
const unsubscribeDiagnostics = core.observe((notice) => {
  if (notice.type === 'diagnostic') console.error(notice.error);
});
```

Call the returned unsubscribe functions when you finish investigating. The browser console also shows run and cleanup errors. Expand `MakooError` to inspect `cause` and the aggregated errors in `errors`. See the [Errors API](../api/errors.md) for error codes.

## The Development Server Did Not Start

Check the first error in the terminal. Confirm that dependencies are installed, the entry file exists, and the command is running in the project directory. If the port is in use, choose another port or close the process using it.

`makooDev()` uses a bridge port separate from Vite, `9999` by default. If the port is in use, Vite can still run, but the terminal does not show injection status. Set another port with `makooDev({ port: 9998 })`.

## The Install Page Opened, but the Page Has No Component

The install page is only for installing the script. Confirm that the script manager finished installing the script and that it is enabled, then open a URL matched by `@match`. After changing `@match`, check whether the script metadata in the script manager has been updated.

## The Script Did Not Run

- Open the script manager's popup menu and confirm that the script is running on the current page.
- Check the browser console for module loading failures or errors thrown by the entry.
- Confirm that `pnpm dev` is still running. The development script needs it to load code.

## `apply()` Throws an Error

Configuration errors are thrown synchronously by `apply()`, and none of the declarations in the batch start. Check the error `code`, confirm that declaration names are unique and selectors are valid, and make sure the declarations were created by `inject()`, `injectEach()`, or `listen()`.

Pass the adapter object directly to the declaration, for example `adapter: vueAdapter`. If the component type does not match the adapter, confirm that `component` and `adapter` belong to the same framework.

## The Component Did Not Appear

Read the injection object's `status` and `lastError`:

- `waiting`: the mount target has not been found. Run `document.querySelector('your injectAt')` in the console to check the selector.
- `failed` and `MAKOO_TARGET_WAIT_TIMEOUT`: the target did not appear before the wait limit. Check `injectAt` or adjust `timeout`.
- `failed` and `MAKOO_MOUNT_FAILED`: the component failed while mounting. Expand `cause` to see the original exception in the component code.
- `failed` and `MAKOO_ATTACHED_LISTENER_FAILED`: an attached-listener failure ended the component round. Check the cause in `lastError`.
- `mounted`: the component is mounted. Check whether host CSS covers or hides it and whether the component container is inside the expected mount target.

When cleanup fails, the error code is `MAKOO_INJECTION_CLEANUP_FAILED`, and the cleanup errors are listed in `lastError.errors`.

## The Component Disappeared After Mounting

When the mount target or component container becomes disconnected from the page, an injection without `reinject` fails with `MAKOO_TARGET_DETACHED`. To recover automatically, set `reinject: true` in the component declaration. See [Handle Node Replacement](./reinject.md).

## The Listener Did Not Fire

- `waiting`: the listener target has not appeared. Check `listenAt`.
- `failed` and `MAKOO_TARGET_WAIT_TIMEOUT`: the listener target did not appear before the wait limit.
- `failed` and `MAKOO_TARGET_DETACHED`: the target left the page and recovery is disabled.
- `bound` but the callback did not run: confirm that the event occurred on the target or one of its descendants. If the site stops event propagation, try `capture: true`.
- The callback ran and then errored: check the console for the error. The listener stays bound, and callback errors are not written to `lastError`.

An attached listener starts looking for its target only after its component mounts. It is not bound while the component is `waiting`.

## A Component Hook Throws

Calling `useAttachedListener(name)` inside an Each Child Injection or with a name that is not declared by the current component throws `MAKOO_VUE_LISTENER_NOT_FOUND` or `MAKOO_REACT_LISTENER_NOT_FOUND`. Confirm that the name matches an attached listener in the component declaration and call the hook at the top level of the component.

`useListener(name)` reads a standalone listener. If that name does not exist or belongs to an attached listener, it throws `MAKOO_INJECTION_NOT_FOUND`.

## The Component No Longer Mounts on the Same Element After Cleanup Fails

Cleanup failure adds a **residue lock** to the affected elements to prevent a new component from overlapping with old resources. The error object's code is `MAKOO_INJECTION_CLEANUP_FAILED`; the specific cleanup errors are in `MakooError.errors`.

After fixing the cleanup problem, you can call `start()`. Starting is allowed, but elements with residue locks are skipped. Reloading the page clears residue locks.

Locks are scoped by injection name. Removing an injection and calling `apply()` again with the same name does not clear its locks; an injection with a different name is unaffected.

When a Vue component throws while mounting, for example when a child component's `setup` throws, Core cannot confirm that Vue fully cleaned up, so the element is locked too. In this case, `lastError.code` is `MAKOO_INJECTION_CLEANUP_FAILED`. `lastError.errors` includes `MAKOO_MOUNT_FAILED` (whose `cause` is the original mount error) and `MAKOO_VUE_PARTIAL_MOUNT_UNCONFIRMED`. Fix the component error, then reload the page.

## The Component or Callback Runs Twice

- Enable only one copy of the script in the script manager. For example, do not enable the development script and the build output at the same time.
- Confirm that `createMakoo()` and `apply()` run only once in the entry.
- If you defined a custom Vite hot update boundary, call `dispose()` to destroy the old instance as described in [Hot Updates](./hmr.md).

## GM APIs Are Unavailable

Import `@makoojs/cli/monkey` from browser code, not from `vite.config.ts`. Confirm that the script manager is running the script on the current page and that the build output's metadata declares the required permissions. The development script always declares `@grant *`; if a GM API is unavailable after building, check the corresponding `@grant`.

## Preview Shows Old Content

`preview` does not compile source code. Run `build` again before `preview`, confirm that both use the same `outDir`, and check that the script manager is running the newly built script.

## Next Steps

- [Local Development](./development.md): view injections and diagnostics in the terminal.
- [Handle Node Replacement](./reinject.md): configure recovery after a target leaves.
- [Read Injection Status](./status.md): subscribe to `status`, `lastError`, and listener status.
