# Instructions for Claude

## Writing style

Write all prose of this repository in the style of ASD-STE100 Simplified Technical English (STE). This prose is the README files, this file, the TSDoc comments and the text that the site shows. The linter [`ste-lint`](https://github.com/mark1russell7/ste-lint) examines it.

- After a change to prose, start `pnpm lint:ste` and correct each finding. CI fails when there is an error.
- Keep each instruction to 20 words or fewer, and each description to 25 words or fewer.
- Do not use the modal verbs (`should`, `may`, `might`, `would`), semicolons or Latin abbreviations (`e.g.`, `i.e.`, `etc.`).
- Use the active voice. Start each sentence of a doc comment with its subject: "This function returns the value", not "Returns the value".
- Put code, file names and commands in code font. The linter counts each code span as one word.
- Add a word to the glossary in `ste.config.json` only if it is a real technical term of the project.

## Where code lives

- Each area of code has one home package. Before you write a helper, find its home with `pnpm exec conventions map <words>`.
- If the home does not have the function, add the function to the home in a pull request. Do not make a local copy.
- Do not make a new package for an area that has a home. Ask the maintainer first.
- In a review, report each new function that belongs in another home.

## New work

- Each new piece of work has three parts: procedures, all kinds of observability, and tests. Work without one part is not done.
- Give each new capability a procedure of `@procedures/client`. A general library also gets a `@procedures` wrapper package.
- Start the programs of others through `@procedures/shell`, with an argument list and no shell.
- Host a server with `@procedures/peer`. The server operates on `@mark1russell7/service`.
- Use the one context of `@mark1russell7/otel-ts`. Do not register a tracer, a propagator or a context manager.
- Give each procedure and each outside call a span. Give each procedure metrics for its rate, errors and duration.
- Write log records with the trace context. Do not use `console` in library code or service code.
- Give each span and log record the context keys. Give a metric point no high cardinality key.
- `docs/INSTRUMENTATION.md` names the necessary keys of each signal. Each service keeps its context gate test.
- Make each error a record with its context and its trace link.
- Test with `@mark1russell7/rigor-testkit`: unit tests, property tests, and `captureTelemetry` for spans, metrics and logs.
- Give each network client and each server a fault test with a plan of `@mark1russell7/rigor-chaos`.
- If a part does not fit the change, record the gap in an issue. Name the issue in the pull request.

## Packages

- Make a new package with `pnpm package add <name> --preset=<preset>`. Do not write `package.json` or `tsconfig.json` by hand.
- Make a server package with `--preset=service`. Only its entry `src/main.ts` uses `run()` of `@mark1russell7/service`.
- A package is a source package. Its `main` is `src/index.ts`, so other packages import its source.
- Each package has a `tsconfig.test.json`. `pnpm typecheck` checks the source and the tests.
- Each public package has a report of its API in `test/api/public-api.txt`. CI fails when the report is not current.
- After a change of a public API, build, start `pnpm exec api-report update`, and commit the report with the change.
- `pnpm check:conventions` examines the rules of this file that a script can examine. CI fails on a break. `pnpm exec conventions --list` shows the rules.
- To keep an exception to a rule, write it with its reason in the field `conventions` of the root `package.json`.

## CI

- The workflows use the shared workflows and actions of the template. `CI.md` tells their inputs.
- Change a shared workflow only in `~/git/template`. A repository changes only the inputs of its callers.

## npm releases

- Do not publish to npm, and do not change npm settings. The owner and one named Claude session do all npm work.
- Do not edit `.github/workflows/release.yml` or `scripts/release/`.
- Is a package that is not on npm a block? Use `workspace:*`, or a `github:` specifier pinned to a commit.
- `RELEASING.md` tells how a release and a new package work.
