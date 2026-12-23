---
name: clean-refactoring
description: Use when refactoring, reviewing or restructuring code, or preparing refactoring PRs: code smells and refactoring techniques, clean code principles, minimal comments and verified changes.
---

# Refactoring and clean code

Goal: maintainable code with the right abstractions, without changing behavior, except for a bug that is fixed and called out.

## 1. How to work

1. Read all the code involved, plus CONTRIBUTING.md and CLAUDE.md: their conventions and scope come first.
2. Run the tests and the typecheck to know the starting point.
3. Name the smell or the broken principle, and the technique that fixes it.
4. Separate what was run and reproduced from what was only read. Reproduce a bug on `main` before reporting it, and check in the tests and docs that the behavior isn't intended.
5. Refactor in small steps, with the tests green at each one.

## 2. What this code base favors

- **Functional core, imperative shell**: pure logic in the middle; process.env, the clock, signals and process.exit at the entry point, injected elsewhere.
- **Parse, don't validate**: options become a frozen `RunConfig` once, then nothing re-checks them.
- **Structured results**: modules return data, only `reporter.mjs` formats it.
- **Illegal states unrepresentable**: a discriminated union rather than optional fields that can't go together.
- **Single source of truth**: a piece of data is read or computed once.
- **YAGNI**: no interface, Strategy or hierarchy without a second real implementation.
- **Rule of three**: factor out at the third copy, or earlier when the copies could diverge.
- Guard clauses over nesting, 0 to 3 parameters, no boolean flag argument, no parameter mutation.
- Typed errors: `SumlyzerError` for the expected ones, a stack trace for bugs, nothing swallowed silently.

## 3. Comments and JSDoc

- A comment explains a non-obvious "why" or a surprising contract, never a "what" the name already says.
- JSDoc types: only what tsc needs. No @returns when the type is inferred, except to tie a function to a shared typedef or when inference fails (discriminated union, new Promise).
- No description that restates a name. Prefer an inline object type (`@param {{ a: string, b: number }} params`) over an exploded `params.x` list when it's short.
- Typedefs for shared shapes, next to the module that produces them.
- A temporary typing workaround: one line saying why, removed as soon as possible.
- Don't rewrite the author's existing comments without a reason.

## 4. Verify, don't assume

- Tests and typecheck green at every step.
- Pure refactoring: compare the output before and after on the fixtures (normalized: durations, paths).
- Every bug fix comes with a test that fails on the old code.
- No performance claim without a measurement (median, several sizes). If the gain is negligible, say so.

## 5. Commits and PRs

- One commit per PR. A Conventional Commits subject of 72 characters max, then 3 to 6 short bullets. No narrative.
- Never any AI attribution: no Co-Authored-By, no "Generated with", commits authored by the maintainer.
- The repository squash-merges: avoid stacked PRs; otherwise rebase the rest on main after each merge.
- A concise PR body: the problem, the change, how it was verified. Follow the repository's template.
- CHANGELOG only for what users see.
