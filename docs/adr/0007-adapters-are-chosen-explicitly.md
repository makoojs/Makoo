# Adapters are chosen explicitly, as objects in the declaration

A component declaration holds the adapter object that mounts it (`adapter: vueAdapter` or `adapter: reactAdapter`). The Core Instance keeps no adapter registry: there is no `useAdapter`, no adapter name, and no "unknown adapter" failure. `component` and `props` are typed from the adapter, so a component or props that do not fit the adapter fail at compile time. Makoo does not infer the adapter from the component's shape, from a filename, or from a CLI suffix.

Explicit choice was kept because one project can mount both Vue and React, and a guess that is wrong fails at mount time on the page instead of at configuration time. Passing the object instead of a registered name removes the second representation of the same choice: with names, the declaration and the instance had to agree through a runtime registry, and TypeScript could not connect the name to the component type.

## Considered Options

- Detect Vue versus React from the component value. Rejected: the two component shapes are not a reliable signal (a Vue functional component and a React function component are both plain functions), and a mixed project would need a tie-break anyway.
- Infer the adapter from a project suffix or from the scaffold framework. Rejected: the scaffold already knows the framework and can write `adapter` into the entry. Inference would hide that choice from later edits.
- Register adapters by name with `useAdapter` and select them with `adapter: 'vue'`. Superseded: it needs a per-instance registry, two configuration errors (`ADAPTER_NOT_FOUND`, `ADAPTER_NAME_CONFLICT`), and an adapter check during `apply`, and the string carries no component or props types.
- Keep names but add a type-level registry through module augmentation. Rejected: the augmentation is global to the TypeScript program while registration is per instance, so a declaration can type-check and still fail at runtime when an instance never registered the adapter. The registry, its check, and both errors would remain.

## Consequences

- Every `inject()` and `injectEach()` that mounts a component sets `adapter` to a `MountAdapter` object, so the file that writes the declaration imports the adapter.
- `MountAdapter` has no identity field; an adapter is identified by the object itself.
- Adding another framework means a new adapter package that exports an adapter object, not a new detection rule or registration step in core.
