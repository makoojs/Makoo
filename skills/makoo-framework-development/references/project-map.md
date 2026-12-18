# Makoo Project Map

Use this file when a change spans packages, adds files, or needs a check on where code should live.

## Package Responsibilities

- `packages/core`: framework-agnostic runtime.
  - `instance/`: `createMakoo`, batch `apply`, registry lookup, disposal, instance observation, and residue locks (`residue.ts`).
  - `runtime/`: Scope tree (`scope/`), state tree and status derivation (`stateNode.ts`), injection object, operations and flush (`injection.ts`), `match` / Appearance (`match.ts`), the shared DOM observer (`observer.ts`), and selector validation.
  - `injections/`: the three injection kinds (`inject/`, `injectEach/`, `listen/`, each with `declaration.ts`), the kind table (`kinds.ts`), and component mounting (`mount.ts`).
  - `adapter/`: the `MountAdapter` contract, `MountedInjection`, and resolving the adapter tag that `makoo()` adds at build time, read when `inject()` / `injectEach()` is called (`adapterTag.ts`).
  - `error/`: `MakooError`, `isMakooError`, `defineMakooErrors`, and `coreErrors`.
- `packages/cli`: config types and resolution (`config/`), project commands (`commands/`), the Vite plugins (`vite/`), the dev bridge (`bridge/`: devframe server, `RuntimeStore`, protocol, and the page-side instrument `runtime.ts`), the dev terminal (`tui/`), and `monkey/` aliases over userscript manager APIs.
  - Keep `entry`, application metadata, and monkey options separate in resolved config.
  - Resolve the configured application module relative to the project root before passing it to `vite-plugin-monkey`.
- `packages/vue`, `packages/react`, `packages/preact`, `packages/svelte`: framework adapters (mount and unmount, in-component hooks or composables, framework-facing errors and type guards). Vue also owns plugin registration (`VuePlugin`).
- `packages/create-makoo`: interactive project scaffold. `template/frameworks/*` holds each framework's declaration (dependencies, Vite plugin, component files, tsconfig), `template/project.ts` runs the shared file-generation pipeline, `template/index.ts` owns the framework table and `generateProject()`, and `paths.ts` resolves package assets and the workspace root for local-dependency debugging.

## Recurring File Patterns

- `index.ts`: re-exports the public package API only.
- `types.ts`: type definitions next to their domain.
- `declaration.ts` (core) or `resolve.ts` (cli): validate or normalize user input at the boundary.
- `defaults.ts`: shared default values, regexes, constants, and fixed identifiers.
- `error.ts`, `errors.ts`, or `XError.ts`: domain failures with stable messages and codes.

## Package-Level Test Focus

- Core tests use real DOM fixtures and drive lifecycle transitions and reentry through injection controls and status.
- Adapter tests cover mount and unmount success and wrapped failure behavior.
- CLI tests cover config transformation, command behavior, and Vite plugin options.
- Template tests check that the generated project matches the current public API.
