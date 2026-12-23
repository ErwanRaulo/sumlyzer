# CLAUDE.md

Read [CONTRIBUTING.md](./CONTRIBUTING.md) first: its scope, architecture table and conventions apply here.

## Commands

- `npm test`: every `test/*.spec.mjs`
- `npm run test:coverage`: same, with the thresholds CI enforces (95% lines and functions, 85% branches)
- `npm run typecheck`: `tsc` in strict mode over `bin/`, `src/`, `scripts/`
- `npm run lint`: ESLint, including the architecture rules
- `npm run security-scan`: js-x-ray, needs Node.js >= 24
- `node bin/sumlyzer.mjs` from a fixture in `test/` to try the CLI

## Code

- [CONTRIBUTING.md](./CONTRIBUTING.md) has the rules; `npm run lint` enforces the architecture ones.
- Windows is supported: workspace paths use `/` on every platform, and the differences live in `platform.mjs`.
- JSDoc holds the types strict `tsc` needs: no `@returns` when it is inferred, no description that restates a name.
- For a refactoring or a review, apply the [`clean-refactoring`](./.claude/skills/clean-refactoring/SKILL.md) skill.
- A refactoring leaves the output identical on the fixtures; a bug fix comes with a test that fails on `main`; a performance claim is measured.

## Git

- Branch from `main`. One commit per PR, squash-merged, so no stacked PRs.
- Commit subject in Conventional Commits, 72 characters max, then 3 to 6 short bullets.
- No AI attribution anywhere: no `Co-Authored-By` or `Claude-Session` trailer, no "Generated with" line in PR bodies. Commits are authored by Erwan Raulo.
- Don't bump the version, tag or publish: the maintainer does, and publishing a GitHub release triggers the npm publish.
