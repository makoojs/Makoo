---
name: makoo-test-review
description: Audit and fix Makoo monorepo tests, then hand the user a behavior list so they never read test code. Use after writing or changing tests in this repository, when presenting AI-generated tests for review, or when the user asks whether tests are meaningful, redundant, stale, or what mutation testing found.
---

# Makoo Test Review

The user does not review test code. You audit the changed tests, fix what is wrong, and hand over a **behavior list**: one plain-language row per behavior the tests guarantee. The user judges only whether each behavior is what they want.

Start after the change's normal `pnpm test <path>` passes. Scope is the changed test files (`git status`, or the diff against the base branch).

## 1. Ask about mutation testing

Before any other step, ask the user with a choice question (in their language), two options:

- run mutation testing first, then review;
- start the review directly.

Run Stryker (step 3) only when the user picks the first option.

## 2. Audit and fix

Apply every rule below to every changed test file. Fix test-only problems directly. A fix that needs production code goes to "Needs your decision" instead.

| Rule | Fix |
|---|---|
| The same behavior is tested twice, or a narrower test is covered by a broader one | Delete the narrower one |
| An assertion is coupled to the implementation: source offsets, internal edit lists, a mock's call structure, intermediate strings that are not part of the output contract | Assert the observable result (valid output, exported names, rendered DOM, error code) |
| A test asserts something unrelated to its title | Remove that assertion |
| A test checks a third-party tool's own output (a compiler, a bundler) | Remove it |
| A test locks in a known bug or gap as expected behavior | Delete it and report the gap |
| A test only works because production code bent its design for it | Report it; do not change production code |
| One test covers many behaviors, or repeats expensive setup such as a build | One `it` per behavior, shared setup in `beforeAll` |
| A deprecated API is used (check the IDE or the package's `.d.ts`) | Switch to the documented replacement |
| A new test file shares its basename with another test file | Rename it; report pre-existing duplicates |
| `toThrow()` with no argument | `toThrow(expect.objectContaining({ code: 'MAKOO_X' }))` |
| `toBeDefined`, `toBeTruthy`, `not.toBe(` as the final state check | Assert the exact expected value |
| Hardcoded dependency versions or large literal file contents | Assert the contract (presence, source of truth such as `recommendedMakooVersions`) |
| `try { … } catch { expect … }` without a guaranteed throw | `expect(() => …).toThrow(…)` |
| A DOM primitive mocked into a state the real DOM cannot reach (e.g. `isConnected` changing between consecutive reads) | Delete the test and the unreachable branch it covers |

Done when every rule has been applied to every changed file, and the changed tests plus `pnpm lint` pass.

## 3. Mutation testing (only if chosen in step 1)

Mutation testing covers `packages/core` and `packages/cli`. `vitest.mutation.config.ts` includes those packages' tests because Stryker requires its initial run to pass; vue/react/create-makoo stay out until their suites are green. When another package's suite passes, extend both that config's `include` and `mutate` in `stryker.config.json` before using this step there.

Mutate only the changed source files:

```bash
pnpm test:mutation --mutate packages/core/src/runtime/injection.ts
```

Stryker writes its output under `.tmp/mutation/`: `report.json` (read mutants with `status: "Survived"`), `index.html`, `incremental.json`, and `sandbox/`. Incremental mode reuses earlier results. Run no other test jobs alongside Stryker: a loaded machine produces false timeouts, and Stryker counts `Timeout` as killed. Before trusting a score that rests on timeouts, apply one timed-out mutation by hand and run the suite: if it passes quickly, the mutant survived.

For each survivor, decide:

- **Behavior should change** → add or tighten a test through public behavior so it fails on this mutation.
- **No observable difference** → equivalent mutant or dead code; report it, or flag the code for removal.
- **Survives on each of two guards that check the same fact** → the guards mask each other. Keep the one right after the point where outside code runs, and test that one (see `skills/makoo-framework-development/references/core-runtime.md`).

Tests exist to pin behavior through the public surface; leave a survivor alive rather than kill it through implementation details.

## 4. Build the behavior list

List the titles with `pnpm exec vitest list <changed test files>`, then write one row per behavior, grouped by test file, in the user's language and in terms of what the product does (no assertion code). While writing it, mark:

- behavior the change was meant to deliver that no row covers;
- titles whose assertions check something weaker or different from what the title claims;
- vocabulary that no longer exists (check `docs/architecture/en/`).

Also answer: would a behavior-preserving refactor break any test, and does at least one test run the real thing end to end (a real build, a real render, a generated scaffold)?

## Review packet

Present to the user, in their language:

```markdown
**Verdict:** <one sentence: trustworthy / gaps found / blocked>

**What I fixed**
<grouped by rule; one line each>

**Behavior list**
| Test file | Behavior it guarantees |
|---|---|

**Surviving mutants** (only if mutation testing ran)
<file:line; mutation; decision>; <mutation score for the mutated files>

**Needs your decision**
<gaps and bugs found, production-design issues, pre-existing problems, behavior that differs from the spec>
```

When a test or survivor reveals behavior that differs from its title or spec, put it under "Needs your decision" after checking `.scratch/` specs and the implementation; the user picks the expected behavior.
