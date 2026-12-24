# Contributing

Thanks for taking the time to contribute!

## Scope

`sumlyzer` is intentionally narrow: **npm workspaces** running **`node:test`**.
Before proposing support for another package manager (pnpm, yarn) or another
test runner (Jest, Vitest, Mocha...), please open an issue to discuss it,
that's a significant expansion of scope, not a small patch.

## Setup

Requires Node.js >= 22.10 (`test:summary` events of `node:test`).

```
git clone <your fork>
cd sumlyzer
npm ci
```

`npm run security-scan` (js-x-ray) needs Node.js >= 24.

## Running the tests

```
npm test
npm run typecheck
npm run lint
```

Try the CLI against a real npm workspaces project while you're at it:

```
node bin/sumlyzer.mjs --help
node /path/to/sumlyzer/bin/sumlyzer.mjs --ff
```

## Architecture

| Module | Role |
| --- | --- |
| `cliArgs.mjs` | `parseCliArgs(argv)`: validates the options into a frozen `RunConfig`, pure |
| `run.mjs` | `main(config, { reporter, signal })`: wires the steps below, returns `{ failed }` |
| `workspaces.mjs` | `loadProject()`: reads every `package.json` once; `selectRunnable()`: script phases |
| `git.mjs` | Every git call: the ref to diff against, the changed files |
| `graph.mjs` | Dependents graph, pure: built from the loaded `package.json` files |
| `schedule.mjs` | Worker pool, `--concurrency`, `--ff` |
| `workspaceProcess.mjs` | `ChildProcesses`: spawns the phases, kills them all at once |
| `platform.mjs` | What differs on Windows: process groups, killing a tree, `PATH` |
| `scriptEnv.mjs`, `npmScriptEnv.mjs` | Child environment: `PATH`, runner options, npm variables |
| `runner.mjs` | The test runner in use (`runners/nodeTest.mjs`), which returns structured results |
| `runners/nodeTestReporter.mjs` | The `node:test` reporter, runs inside each workspace's process |
| `runners/nodeTestJunitReporter.mjs` | Same, for `--junit`: one file per process |
| `runners/nodeTestEvents.mjs` | The protocol between that reporter and sumlyzer |
| `rerunQueue.mjs` | `--watch` scheduling: one run at a time, edits told apart from generated files |
| `advice.mjs` | `--advice`: which workspaces would gain from a single process, pure |
| `changed.mjs`, `watch.mjs`, `junitReport.mjs` | `--changed`, `--watch`, `--junit` (`junit.mjs` merges the XML, pure) |
| `errors.mjs` | The expected errors, printed without a stack trace |
| `reporter.mjs` | Terminal output, the only module that writes; passed to `main()` by the CLI |
| `githubReporter.mjs` | Same, with the workspace results in GitHub Actions groups |

## Conventions

- Keep runtime dependencies to a minimum (currently only `glob`). Prefer a
  native Node.js API over adding a package.
- Keep `src/` functions small and pure where possible, so they can be unit
  tested directly (`test/<module>.spec.mjs`) without depending on hidden
  state. End-to-end behavior goes through the CLI (`test/cli.spec.mjs`).
- `src/` never calls `process.exit()` nor listens to signals: the CLI owns
  both, and stops a run through the `AbortSignal` it passes to `main()`.
  `npm run lint` enforces it, along with "only `reporter.mjs` writes
  output" (see `eslint.config.mjs`).
- Only export what `bin/sumlyzer.mjs` or the test suite actually import.
  Everything else stays internal (see `package.json`, which has no `main` /
  `exports`, the CLI is the only public surface).
- `npm run typecheck` runs `tsc` in strict mode over plain JavaScript: give
  new functions JSDoc types for their parameters (and their return value
  when it isn't obvious). The shared shapes (`RunConfig`, `Workspace`,
  `WorkspaceResult`, `Reporter`...) are typedefs next to their producer.
- No comments explaining *what* code does, name things clearly instead.
  A comment is only worth it for a non-obvious *why*.

## Submitting changes

1. Fork the repo and create a branch from `main`.
2. Make your change, with a test if it changes behavior.
3. Make sure `npm test`, `npm run typecheck` and `npm run lint` pass.
4. Add a line under `## [Unreleased]` in [CHANGELOG.md](./CHANGELOG.md) if
   the change is user-facing.
5. Open a pull request describing the problem it solves.

## Reporting bugs

Please include: the command you ran, your Node version, and, if the bug is
about parsing test output, the relevant snippet of `node:test`'s output
that didn't parse as expected.
