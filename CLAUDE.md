# CLAUDE.md

Read [CONTRIBUTING.md](./CONTRIBUTING.md) first: its scope, architecture table and conventions apply here.

## Commands

- `npm test`: every `test/*.spec.mjs`
- `npm run test:coverage`: same, with the thresholds CI enforces (95% lines and functions, 85% branches)
- `npm run typecheck`: `tsc` in strict mode over `bin/`, `src/`, `scripts/`
- `npm run lint`: ESLint, including the architecture rules below
- `npm run security-scan`: js-x-ray, needs Node.js >= 24
- `node bin/sumlyzer.mjs` from a fixture in `test/` to try the CLI

## Code

- Scope stays npm workspaces + `node:test`; `glob` is the only runtime dependency.
- Only `reporter.mjs` writes output. `src/` never calls `process.exit()` nor listens to signals: `bin/sumlyzer.mjs` owns both and stops a run through the `AbortSignal` it passes to `main()`.
- Windows is supported: workspace paths use `/` on every platform, and the POSIX/Windows differences live in `platform.mjs`.
- Pure functions get unit tests in `test/<module>.spec.mjs`; end-to-end behavior goes through `test/cli.spec.mjs` and a fixture.
- Comments explain a non-obvious why, never what. JSDoc holds the types strict `tsc` needs: no `@returns` when it is inferred, no description that restates a name.
- For a refactoring or a review, apply the `clean-refactoring` skill ([.claude/skills/clean-refactoring/SKILL.md](./.claude/skills/clean-refactoring/SKILL.md)).

## Before opening a PR

- `npm test`, `npm run typecheck` and `npm run lint` pass.
- A refactoring leaves the output identical on the fixtures; a bug fix comes with a test that fails on `main`; a performance claim is measured.
- User-facing changes get a line under `## [Unreleased]` in CHANGELOG.md.

## Git

- Branch from `main`. One commit per PR, squash-merged, so no stacked PRs.
- Commit subject in Conventional Commits, 72 characters max, then 3 to 6 short bullets.
- No AI attribution anywhere: no `Co-Authored-By` or `Claude-Session` trailer, no "Generated with" line in PR bodies. Commits are authored by Erwan Raulo.
- Don't bump the version, tag or publish: the maintainer releases (version bump PR, then a tag on `main`, published to npm through trusted publishing).
