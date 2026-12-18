# Contributing Guide

Welcome to Makoo. This guide covers the day-to-day workflow and conventions to keep in mind before opening a PR.

## Setup

Makoo is a pnpm workspace monorepo:

```bash
pnpm install
```

Commands you will use most often:

```bash
pnpm build
pnpm test
pnpm docs:build
pnpm changeset
```

## Project Structure

- `packages/core`: framework-agnostic runtime core.
- `packages/cli`: CLI commands, config resolution, Vite plugins, and userscript integration.
- `packages/vue`: Vue adapter and `VuePlugin`.
- `packages/react`: React adapter.
- `packages/preact`: Preact adapter.
- `packages/svelte`: Svelte adapter.
- `packages/create-makoo`: interactive project scaffold.
- `apps/docs-website`: VitePress documentation site.

Keep changes inside the package that owns the responsibility. Framework-specific code does not belong in `packages/core`.

## Local Checks

Run the checks that match your change before opening a PR. CI runs them too, so catching issues locally saves a round trip.

For any code change, run at least:

```bash
pnpm test
```

If you touched public APIs, CLI behavior, build outputs, `exports`, or package dependencies, build first:

```bash
pnpm build
pnpm test
```

If you edited documentation, build the site and open it locally with `pnpm docs:dev` to check layout, navigation, and links:

```bash
pnpm docs:build
pnpm docs:dev
```

## Branch Naming

Name branches as `<type>/<short-description>` in lowercase English with `-` between words:

```text
feat/vue-plugin-options
fix/cli-config-resolution
docs/getting-started
ci/changesets-release
```

Common types:

- `feat`: new feature
- `fix`: bug fix
- `docs`: documentation
- `test`: tests
- `refactor`: behavior-preserving refactor
- `chore`: tooling, config, dependencies, or maintenance
- `ci`: CI/CD

## Commit Messages

Follow Conventional Commits (`<type>: <summary>`) in concise English, using the same types as branch names:

```text
feat: add vue plugin options
fix: resolve cli config path
docs: update getting started guide
ci: add changesets release workflow
```

## Issues and Pull Requests

Linking an issue is optional. Small fixes, docs edits, and maintenance PRs do not need one. If your PR resolves an existing issue, add `Closes #123` to the description.

PR titles use the same Conventional Commits format as commit messages:

```text
feat: add vue plugin options
fix: resolve cli config path
docs: update getting started guide
```

Fill out the PR template under `.github`. The maintainer reviews PRs; make sure CI is green and the Changeset matches your change before merge.

## Changesets

If your change affects npm users, add a Changeset before committing:

```bash
pnpm changeset
```

Add one when you fix a bug in a published package, add a feature, change a public API or CLI behavior, or change build outputs, exports, or package dependencies.

Skip it for test-only changes, docs-only changes, internal CI/tooling tweaks, or refactors that do not change published package behavior.

CI prints a warning (without failing the build) if a publishable package changes without a `.changeset/*.md` file. Do not add a Changeset to an auto-generated `Version Packages` PR.

## Releases

Makoo uses Changesets for versioning, changelogs, and npm publishing:

1. A PR merges into `main`.
2. The release workflow opens or updates the `Version Packages` PR.
3. Merging `Version Packages` triggers CI to build, test, and publish the updated packages.

Do not bump package versions by hand outside a Changesets release PR.

## Documentation

Docs live under `apps/docs-website/docs` and deploy via GitHub Pages. After editing docs, run `pnpm docs:build` and inspect the rendered pages in your browser before submitting.
