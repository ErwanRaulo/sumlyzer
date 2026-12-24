<p align="center">
  <img src="https://github.com/ErwanRaulo/sumlyzer/blob/main/logo.png?raw=true" alt="Sumlyzer logo" width="140" />
</p>

<h1 align="center">Sumlyzer</h1>

<p align="center">
  <a href="https://github.com/ErwanRaulo/sumlyzer/actions/workflows/ci.yml"><img src="https://github.com/ErwanRaulo/sumlyzer/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://www.npmjs.com/package/sumlyzer"><img src="https://img.shields.io/npm/v/sumlyzer.svg" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/sumlyzer"><img src="https://img.shields.io/npm/dm/sumlyzer.svg" alt="npm downloads" /></a>
  <a href="https://www.npmjs.com/package/sumlyzer"><img src="https://img.shields.io/node/v/sumlyzer.svg" alt="node engine" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/npm/l/sumlyzer.svg" alt="license" /></a>
</p>

<p align="center"><b>A better feedback loop for monorepos organized under npm workspaces</b></p>

`npm run test --workspaces --if-present` runs every workspace but gives no
summary, no fail-fast, and buries an early failure under everyone else's
output. Sumlyzer fixes that, and runs workspaces concurrently too (~3.5x
faster, see [Benchmark](#benchmark)).

Scope: **npm workspaces** running **`node:test`** only, for now. No
pnpm/yarn, no Jest/Vitest/Mocha. Tested on Linux, macOS and Windows, with
Node.js 22, 24 and 26.

## Install

```
npm install --save-dev sumlyzer
```

## Usage

```
npx sumlyzer [options]
```

Run from the root of an npm workspaces project.

| Flag | Default | Description |
| --- | --- | --- |
| `--script <name>` | `test` | npm script to run per workspace |
| `--ff` | off | stop everything at the first failing test |
| `-c, --concurrency <n>` | `1` | run up to `<n>` workspaces at once |
| `--changed` | off | only run changed workspaces and the ones that depend on them |
| `--junit <path>` | off | write an aggregated JUnit XML report |
| `--ref <ref>` | auto-detect | git ref to diff against for `--changed` |
| `-w, --watch` | off | re-run changed workspaces and the ones that depend on them (not with `--junit`) |
| `-v, --version` | | print the sumlyzer version |
| `-h, --help` | | print usage |

Exit code: `0` if every workspace passes, `1` if one fails or on an error, `130`/`143` when interrupted.

![fail fast example](https://github.com/ErwanRaulo/sumlyzer/blob/main/example.png?raw=true)

## Benchmark

15-workspace monorepo, each workspace's `test` script doing real work (coverage + type-checking):

| Command | Wall-clock time |
| --- | --- |
| `npm run test --workspaces --if-present` | ~22s |
| `sumlyzer` (sequential) | ~21s |
| `sumlyzer --concurrency 8` | **~6s** |

### Faster test files

`node --test` starts a Node.js process per test file. With many small files, most
of the time goes there. In a workspace's `test` script, Node.js can run them all in
one process instead:

```
"test": "node --test --test-isolation=none"
```

With Node.js 22, the flag is `--experimental-test-isolation=none`. On 8 workspaces
of 4 small files, `sumlyzer -c 4` went from 0.58s to 0.20s.

Files then share their state (globals, `process.env`, modules) and run one after
the other, so it suits light, independent tests best.

## Use with an AI agent

An agent with a terminal needs nothing more than the CLI: the output is short and
the exit code is clear. Add this to your `AGENTS.md` or `CLAUDE.md`:

```
- While working, run `npx sumlyzer --ff --changed`: it tests the workspaces you
  changed and the ones that depend on them, and stops at the first failing test.
- Before finishing, run `npx sumlyzer` to test every workspace.
```

## Reference

- **`--junit`**: each `<testsuite>` is prefixed with its workspace name. A workspace that produces no report is left out, with a warning.
- **`--changed --watch`**: only the first run is limited to the changed workspaces, then every workspace is watched.
- **`--ff`**: the failing workspace is stopped at its first failing test, so it has no test counts. The others are skipped, including those already running. With `--junit`, running workspaces finish, to keep the report complete.
- **`--changed`**: without `--ref`, compares to `HEAD` if there are uncommitted changes, else to the merge-base with the upstream. In CI, pass `--ref`: a detached checkout has no upstream, which is an error.
- **`--watch`**: ignores `node_modules`, `coverage`, dotfiles, and the files a script writes during the first run. Stop with `Ctrl+C`.
- **Dependents** (`--changed`, `--watch`) are followed transitively through `dependencies`, `devDependencies`, `peerDependencies` and `optionalDependencies`.
- **GitHub Actions**: each workspace's output is folded in a `::group::` block.
- A workspace whose script sets its own `--test-reporter` is skipped, and listed as such in the summary: it would collide with sumlyzer's.

npm has no fail-fast for `--workspaces` yet, see [npm/rfcs#575](https://github.com/npm/rfcs/issues/575).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Release history is in [CHANGELOG.md](./CHANGELOG.md).

## Security

Please report vulnerabilities privately, see [SECURITY.md](./SECURITY.md).

## License

MIT
