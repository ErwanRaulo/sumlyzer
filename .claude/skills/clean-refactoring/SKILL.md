---
name: clean-refactoring
description: Use when refactoring, reviewing or restructuring code, or preparing refactoring PRs: code smells and refactoring techniques, clean code principles, minimal comments and verified changes.
---

# Refactoring and clean code

Goal: maintainable code with the right abstractions, without changing behavior (except for a bug that is fixed and called out). The entries below are short reminders adapted to JavaScript/TypeScript ("method" means function, "class" means class or module).

## 1. How to work

1. Read all the code involved, plus CONTRIBUTING.md and CLAUDE.md: their conventions and scope come first.
2. Run the tests and the typecheck to know the starting point.
3. Find the smells (section 3) and the principles being broken (section 2), then pick the technique (section 4). Name them in the review.
4. Separate what was verified (run, reproduced) from what was only read. Reproduce a bug on the main branch before reporting it; check that a behavior isn't intended (tests, docs) before calling it a bug.
5. Refactor in small steps, with the tests green at each one.

## 2. Clean code principles

### Design
- **SRP**: a module or a function has one reason to change.
- **OCP**: add a variant without changing existing code (polymorphism, a table of handlers), once variants actually exist.
- **LSP**: one variant can replace another without surprising the caller.
- **ISP**: small interfaces, shaped by what each client uses.
- **DIP**: the core doesn't depend on details (fs, process, network); they are injected into it.
- **Law of Demeter**: only talk to direct neighbors (parameters, fields, objects you created); no `a.b.c.d()`.
- **Tell, Don't Ask**: ask an object to do something, rather than reading its state to decide for it.
- **High cohesion, low coupling**: what changes together lives together; dependencies between modules stay few and explicit.
- **Separation of concerns**: the domain returns structured data; a single layer formats and writes it.
- **Composition over inheritance**: inherit only for a real "is a" relationship (e.g. an error hierarchy).
- **CQS**: a function returns a value or changes state, not both.
- **Functional core, imperative shell**: pure logic in the middle, effects (I/O, process.env, process.exit, process.platform, signals, the clock) at the entry point and injected elsewhere (parameter, AbortSignal, platform object).
- **Ports and adapters**: wrap third-party libraries behind a small function or module of your own.
- **Single source of truth**: a piece of data is read or computed once.
- **Immutability**: objects are complete and frozen from creation, never mutated along the way.
- **Make illegal states unrepresentable**: discriminated unions rather than incompatible optional fields.
- **Parse, don't validate**: turn inputs into a safe type once, at the boundary (e.g. CLI options into a frozen config), then stop re-checking.
- **Encapsulation**: only export what is used; private fields (`#`) for internal state.

### Simplicity
- **KISS**: the simplest solution that works.
- **YAGNI**: no interface, Strategy or hierarchy without a second real implementation, or when the project's scope rules it out.
- **DRY**: one piece of knowledge, one place. Rule of three: tolerate one duplicate, factor out at the third, unless the copies may diverge (that's a bug waiting).
- **Least surprise**: a name, a signature and a behavior that do what the reader expects.
- **Explicit over implicit**: no hidden conventions (an undefined slot meaning "skipped", an assumed call order).
- **Boy scout rule**: leave the code a little cleaner, within the scope of the task.

### Functions
- Small, with one purpose and a name that says it.
- **One level of abstraction per function**; read top to bottom (step-down rule), the caller before the callees.
- Few parameters (0 to 3); beyond that, a parameter object.
- **No boolean flag argument**: two explicit functions.
- No hidden side effect; don't mutate the parameters you receive.
- Guard clauses rather than nesting.

### Naming
- Names that reveal intent, pronounceable, without obscure abbreviations.
- A consistent vocabulary: one word per concept, the same everywhere (domain language).
- Functions are verbs, data are nouns, booleans start with `is`/`has`/`should`.
- No type encoded in names.

### Errors
- **Fail fast**: validate early, fail loudly.
- Typed exceptions rather than return codes; separate expected errors (a clean message) from bugs (a stack trace).
- Don't return or pass `null` when an empty list or a neutral object will do.
- Never swallow an error silently.

### Tests
- **F.I.R.S.T.**: fast, independent, repeatable, self-validating, timely.
- Test behavior, not implementation; one concept per test; Arrange-Act-Assert.
- Pure logic gets unit tests; end-to-end tests cover the wiring.

## 3. Code smells and remedies

### Bloaters
- **Long Method**: a function does several things or needs comments to be followed. → Extract Method, Replace Temp with Query, Introduce Parameter Object, Decompose Conditional, Replace Method with Method Object.
- **Large Class**: a module or a class carries several responsibilities. → Extract Class, Extract Subclass, Extract Interface.
- **Primitive Obsession**: strings, numbers or arrays standing in for a concept (a status string, a tuple). → Replace Data Value with Object, Replace Type Code with Class, Replace Array with Object, Introduce Parameter Object.
- **Long Parameter List**: more than 3-4 parameters, or options repacked into another object. → Introduce Parameter Object, Preserve Whole Object, Replace Parameter with Method Call.
- **Data Clumps**: the same variables always travel together. → Extract Class, Introduce Parameter Object.

### Object-Orientation Abusers
- **Switch Statements**: the same switch or if/else on a type or a mode, repeated in several places. → Replace Conditional with Polymorphism, Replace Type Code with State/Strategy, Replace Parameter with Explicit Methods.
- **Temporary Field**: a field set only in some cases. → Extract Class, Introduce Null Object.
- **Refused Bequest**: a subclass uses only part of what it inherits. → Replace Inheritance with Delegation, Push Down Method/Field.
- **Alternative Classes with Different Interfaces**: two classes do the same thing under different names. → Rename Method, Move Method, Extract Superclass.

### Change Preventers
- **Divergent Change**: one module changes for unrelated reasons. → Extract Class, split by responsibility.
- **Shotgun Surgery**: one change means touching many files. → Move Method, Move Field, Inline Class to bring things together.
- **Parallel Inheritance Hierarchies**: adding a subclass here forces adding one there. → Move Method/Field to merge the hierarchies.

### Dispensables
- **Comments**: a comment explaining "what" makes up for unclear code. → Extract Method, Extract Variable, Rename Method, Introduce Assertion. Keep the "why".
- **Duplicate Code**: the same logic in several places, especially when the copies have diverged (likely a bug). → Extract Method, Pull Up Method, Form Template Method, Substitute Algorithm.
- **Data Class**: a structure with no behavior, handled from the outside. → Move Method into it, Encapsulate Field/Collection. In JS, a frozen object plus pure functions is fine.
- **Dead Code**: code, an export or a parameter that is never used. → delete it, Remove Parameter.
- **Lazy Class**: a module or a class that doesn't justify itself. → Inline Class, Collapse Hierarchy.
- **Speculative Generality**: an abstraction "for later" with no use. → Collapse Hierarchy, Inline Class, Remove Parameter.

### Couplers
- **Feature Envy**: a function mostly uses another module's data. → Move Method, Extract Method.
- **Inappropriate Intimacy**: two modules depend on each other's internals. → Move Method/Field, Hide Delegate, Replace Inheritance with Delegation.
- **Message Chains**: `a.b().c().d()` (breaks the Law of Demeter). → Hide Delegate, Extract Method.
- **Middle Man**: a module only delegates. → Remove Middle Man, Inline Method.
- **Incomplete Library Class**: a library doesn't provide what's needed. → Introduce Foreign Method, Introduce Local Extension (a wrapper).

### Other common smells
- **Tramp data**: data passed through functions that don't use it. → Extract Class (an object that carries it), injection.
- **Global state, hidden dependency**: reading process.env, the clock or a singleton deep in the code. → inject it from the entry point.
- **Flag argument**: a boolean that switches behavior. → Replace Parameter with Explicit Methods.
- **Mutation after creation**: an object created incomplete then filled in. → build it complete, Remove Setting Method.

## 4. Refactoring techniques

Format: when to use it → how, and the pitfall to avoid.

### Composing functions
- **Extract Method**: a block has a nameable purpose → move it into a well-named function. Pitfall: extracting fragments with no purpose of their own.
- **Inline Method**: the body is as clear as the name → replace the calls with the body.
- **Extract Variable**: a complex expression → a well-named variable.
- **Inline Temp**: a variable adds nothing → use the expression directly.
- **Replace Temp with Query**: a computed, reusable variable → a function. Pitfall: costly recomputation.
- **Split Temporary Variable**: a variable used for two things → one variable per role (const).
- **Remove Assignments to Parameters**: a parameter is reassigned → a local variable.
- **Replace Method with Method Object**: a long function with tangled variables → a class whose variables become fields, then split it.
- **Substitute Algorithm**: a simpler algorithm exists (native API, `Object.groupBy`, `Set`) → replace it.

### Moving responsibilities
- **Move Method / Move Field**: a function or data mostly serves another module → move it there.
- **Extract Class**: part of the data and functions forms a concept → a new class or module.
- **Inline Class**: a class or module doesn't do enough → merge it.
- **Hide Delegate**: the client goes through one object to reach another → expose the method directly.
- **Remove Middle Man**: too many trivial delegations → let the client call the final object.
- **Introduce Foreign Method**: a library lacks one function → a small local function taking the object as a parameter.
- **Introduce Local Extension**: it lacks several → a dedicated wrapper.

### Organizing data
- **Self Encapsulate Field**: direct access to a field that needs logic → getter/setter.
- **Replace Data Value with Object**: a plain value gains behavior → a dedicated object or typedef.
- **Change Value to Reference**: several copies of the same object to keep in sync → one shared instance (registry, Map).
- **Change Reference to Value**: a small, rarely changed object → an immutable value.
- **Replace Array with Object**: an array mixes data of different kinds → an object with named fields.
- **Duplicate Observed Data**: domain data stored in the UI → separate it, sync through observation.
- **Change Unidirectional Association to Bidirectional / Bidirectional to Unidirectional**: add a back link only when needed; remove the one nobody uses (less coupling).
- **Encapsulate Field**: a public field → private (`#field`) with controlled access.
- **Encapsulate Collection**: an exposed, mutable collection → return a copy or a read-only view, with add/remove methods.
- **Replace Magic Number with Symbolic Constant**: a "magic" number or string → a named constant.
- **Replace Type Code with Class**: a type code with no behavior → a class or a typed union of literals.
- **Replace Type Code with Subclasses**: the type code changes behavior and never changes → subclasses.
- **Replace Type Code with State/Strategy**: the code changes behavior and can change → a state or strategy object (e.g. one object per platform).
- **Replace Subclass with Fields**: subclasses differ only by constants → fields.

### Simplifying conditionals
- **Decompose Conditional**: a complex condition and branches → named functions for the condition and each branch.
- **Consolidate Conditional Expression**: several tests leading to the same result → one named test.
- **Consolidate Duplicate Conditional Fragments**: the same code in every branch → move it out of the if.
- **Remove Control Flag**: a boolean drives a loop → `break`, `return` or a cancellation signal. Keep the flag when several workers share it.
- **Replace Nested Conditional with Guard Clauses**: nesting → early exits for the special cases.
- **Replace Conditional with Polymorphism**: branches on a type or a mode → one object per variant, with the same interface.
- **Introduce Null Object**: repeated null checks → a neutral object (empty list, silent reporter).
- **Introduce Assertion**: an implicit assumption → an explicit assertion or error.

### Simplifying calls
- **Rename Method**: the name doesn't say what the function does → rename it.
- **Add Parameter / Remove Parameter**: add only what's required; remove what's no longer used.
- **Separate Query from Modifier**: a function returns a value and changes state → two functions (CQS).
- **Parameterize Method**: several near-identical functions → one with a parameter.
- **Replace Parameter with Explicit Methods**: a parameter picks between behaviors → one function per behavior.
- **Preserve Whole Object**: several fields pulled out of an object to pass them → pass the object. Pitfall: coupling the callee to the whole object when it uses one field.
- **Replace Parameter with Method Call**: the callee can get the value itself → stop passing it.
- **Introduce Parameter Object**: a recurring group of parameters → a (frozen) object or a typedef.
- **Remove Setting Method**: a value must only be set at creation → remove the setter, immutable object.
- **Hide Method**: a function only used internally → don't export it, or make it `#private`.
- **Replace Constructor with Factory Method**: construction needs logic or picks the type → a factory function.
- **Replace Error Code with Exception**: a return code signals an error → a typed exception (domain error hierarchy).
- **Replace Exception with Test**: an exception for a predictable case → test the condition first.

### Generalization
In JS, prefer composition; use inheritance only for a real "is a" relationship.
- **Pull Up Field / Pull Up Method / Pull Up Constructor Body**: identical code in subclasses → move it up to the parent.
- **Push Down Field / Push Down Method**: used by a single subclass → move it down.
- **Extract Subclass**: part of the behavior is only used in some cases → a subclass.
- **Extract Superclass**: two classes share fields and methods → a common parent.
- **Extract Interface**: several clients use the same subset → an interface (JSDoc typedef / TS interface).
- **Collapse Hierarchy**: parent and child are almost the same → merge them.
- **Form Template Method**: same steps, different details → a shared skeleton, with the varying steps supplied by the variants.
- **Replace Inheritance with Delegation**: the subclass uses only part of its parent → a field it delegates to (composition).
- **Replace Delegation with Inheritance**: the class delegates everything to one object → inherit (rare; check that "is a" holds).

## 5. Comments and JSDoc

- A comment explains a non-obvious "why" or a surprising contract, never a "what" the name already says.
- JSDoc types: only what tsc needs. No @returns when the type is inferred, except to tie a function to a shared typedef or when inference fails (discriminated union, new Promise).
- No description that restates a name. Prefer an inline object type (`@param {{ a: string, b: number }} params`) over an exploded `params.x` list when it's short.
- Typedefs for shared shapes, next to the module that produces them.
- A temporary typing workaround: one line saying why, removed as soon as possible.
- Don't rewrite the author's existing comments without a reason.

## 6. Verify, don't assume

- Tests and typecheck green at every step.
- Pure refactoring: compare the output before and after on the fixtures (normalized: durations, paths).
- Every bug fix comes with a test that fails on the old code.
- No performance claim without a measurement (median, several sizes). If the gain is negligible, say so.

## 7. Commits and PRs

- One commit per PR. A Conventional Commits subject of 72 characters max, then 3 to 6 short bullets. No narrative.
- Never any AI attribution: no Co-Authored-By, no "Generated with", commits authored by the maintainer.
- The repository squash-merges: avoid stacked PRs; otherwise rebase the rest on main after each merge.
- A concise PR body: the problem, the change, how it was verified. Follow the repository's template.
- CHANGELOG only for what users see.

## 8. Final checklist

- [ ] Smells and broken principles named, with a technique picked for each
- [ ] Behavior unchanged, or every difference listed and tested
- [ ] No duplication and no second source of truth introduced
- [ ] No global effect added to the library
- [ ] Every added comment or JSDoc line is needed
- [ ] Claims verified (bug reproduced, performance measured)
- [ ] A single commit, a concise message, no attribution
