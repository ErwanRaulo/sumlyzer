# Changelog

All notable changes to this project are documented here. The format is based
on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `--advice` lists the workspaces whose test files would run faster in a single
  process (`--test-isolation=none`), with the estimated time.

### Changed

- `--ff` stops at the first failing test, and stops the workspaces already
  running, instead of waiting for them to finish (except with `--junit`).
- The summary lists the workspaces skipped for their own `--test-reporter`.
- Node.js 22.10 is the minimum: older versions showed no test counts.
- `--changed` without `--ref` fails when there is nothing to compare against (no
  uncommitted changes and no upstream, like in a CI checkout), instead of
  passing without running anything.

### Fixed

- A script ignoring `SIGTERM` survived `Ctrl+C`; it is now killed after 2 seconds.
- `--watch` attributed a change inside a nested workspace to its parent
  workspace, while `--changed` already picked the innermost one.
- `Ctrl+C` during a `--watch` re-run exited with code 130 without printing
  `[watch] stopping.`; it now stops like it does between runs.
- A workspace that couldn't be launched during a `--watch` re-run crashed
  sumlyzer with a stack trace instead of its one-line error.
- `--changed` ran nothing and passed when the project is in a subdirectory of
  the git repository, or when the changed file has a non-ASCII name.
- `--changed` missed the workspace a file was moved out of.
- `--changed` and `--watch` missed the dependents linked through
  `peerDependencies` or `optionalDependencies`.
- An empty `--ref`, `--junit` or `--script` (an unset CI variable) is now an
  error, instead of being ignored.
- `--watch` lost a change made while its workspace was running; it now re-runs
  the workspace right after.
- `--watch` could start a re-run while another was in progress, mixing their
  outputs and exceeding `--concurrency`.
- `--changed --watch` only watched the workspaces changed at startup, and exited
  when there were none; it now watches them all.
- `Ctrl+C` during a `--watch` re-run no longer reports the interrupted
  workspace as failed.
- `"workspaces": { "packages": [...] }` crashed sumlyzer with a stack trace,
  although npm accepts it.
- A script running `node --test` several times only reported the counts and the
  JUnit results of the last one.
- What the tests of a failing file print is shown, after its failures.
- A failing `todo` test, which doesn't fail the run, was listed as a failure.
- A failure inside `describe()` was listed again for each enclosing suite.
- `node <file>` scripts, without `--test`, showed no counts, and a test writing
  to stdout without a final newline broke their results.

## [1.6.0] - 2026-11-27

### Changed

- `--changed` also runs the workspaces that depend on a changed one, like `--watch`.

## [1.5.0] - 2026-11-26

### Added

- `-v, --version` prints the installed version.

### Fixed

- Scripts and their `pre`/`post` hooks get the same `npm_package_*` and
  `npm_lifecycle_*` variables as with `npm run`.
- A missing or invalid root `package.json` prints a one-line error instead
  of a stack trace.
- Windows: `node:test` workspaces crashed, `--junit` paths lost their
  separators, `--changed`/`--watch` matched no workspace.

## [1.4.1] - 2026-11-25

### Security

- `--ref` can no longer be parsed by `git diff` as an option or a pathspec.
  A value such as `--ref=--output=<file>` used to make git create or
  overwrite `<file>`, and a ref matching a file name was silently treated as
  a path ([#46](https://github.com/ErwanRaulo/sumlyzer/pull/46)).
- Bump `glob` to `^14.0.6` (runtime) and dev dependencies to clear the
  `glob`, `minimatch`, `brace-expansion` and `fast-xml-parser` advisories
  reported by `npm audit` ([#43](https://github.com/ErwanRaulo/sumlyzer/pull/43)).

### Documentation

- Add this changelog, a CI badge and a security section to the README.
- Fix outdated statements in `SECURITY.md` and `CONTRIBUTING.md`.

## [1.4.0] - 2026-09-08

### Added

- `--watch` mode: re-runs changed workspaces and the workspaces that depend
  on them ([#26](https://github.com/ErwanRaulo/sumlyzer/pull/26)).

## [1.3.1]

No release notes, see the [diff](https://github.com/ErwanRaulo/sumlyzer/compare/v1.3.0...v1.3.1).

## [1.3.0] - 2026-09-03

### Added

- `--changed` / `--ref`: only run workspaces with changes, via git diff
  ([#18](https://github.com/ErwanRaulo/sumlyzer/pull/18)).
- Support npm `pre`/`post` lifecycle hooks of the test script
  ([#20](https://github.com/ErwanRaulo/sumlyzer/pull/20)).

### Changed

- Spawn fewer processes per workspace ([#19](https://github.com/ErwanRaulo/sumlyzer/pull/19)).

## [1.2.0] - 2026-08-20

### Changed

- Skip/todo/cancelled counts moved to a footnote; duplicate duration and
  test-count output removed.
- Internal refactor of workspace listing, output capture and run loop.

### Fixed

- README example of sumlyzer's output.

## [1.1.0] - 2026-08-19

### Added

- Resolve `workspaces` glob patterns.
- Clear message when no workspace is eligible.

### Changed

- Runner logic decoupled from `node:test`.
- More reliable skipped-workspace count.

## [1.0.1] - 2026-08-11

### Added

- Own `node:test` reporter; workspaces using a custom reporter are detected.
- All workspaces with an invalid `package.json` are listed at once.

### Changed

- Output read as stream chunks instead of being buffered in memory.

### Fixed

- Child processes are cleaned up properly instead of being killed mid-flight.

## [1.0.0]

No release notes, see the [diff](https://github.com/ErwanRaulo/sumlyzer/compare/v0.6.0...v1.0.0).

## [0.6.0] - 2026-08-05

### Changed

- `--concurrency` is clamped to the OS available parallelism.
- Fewer regex instances and less string splitting when parsing large outputs.

Earlier versions (`0.1.1` to `0.5.3`) have no release notes, see the
[tags](https://github.com/ErwanRaulo/sumlyzer/tags).

[Unreleased]: https://github.com/ErwanRaulo/sumlyzer/compare/v1.6.0...HEAD
[1.6.0]: https://github.com/ErwanRaulo/sumlyzer/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/ErwanRaulo/sumlyzer/compare/v1.4.1...v1.5.0
[1.4.1]: https://github.com/ErwanRaulo/sumlyzer/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/ErwanRaulo/sumlyzer/compare/v1.3.1...v1.4.0
[1.3.1]: https://github.com/ErwanRaulo/sumlyzer/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/ErwanRaulo/sumlyzer/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/ErwanRaulo/sumlyzer/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/ErwanRaulo/sumlyzer/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/ErwanRaulo/sumlyzer/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/ErwanRaulo/sumlyzer/compare/v0.6.0...v1.0.0
[0.6.0]: https://github.com/ErwanRaulo/sumlyzer/compare/v0.5.3...v0.6.0
