// The map of homes: for each area of code, the one package where that code lives.
import { readFileSync } from "node:fs";

/** The state of a home: on npm, in a repository but not on npm, only on a roadmap, or with no package. */
export type HomeState = "published" | "unpublished" | "planned" | "none";

/** A function that a home has as a member of an export, and the name that a local copy of it has. */
export interface HomeMember {
  /** The whole name of a local copy, for example `mixColor`. */
  readonly name: string;
  /** The member that does the work of the copy, for example `Color.mix`. */
  readonly use: string;
  /** The package that exports the member. */
  readonly package: string;
  /** The first day (`YYYY-MM-DD`, UTC) on which a copy fails the check. Before that day, a copy is a warning. */
  readonly failsFrom: string;
}

/** One area of code and its home. */
export interface Home {
  /** The id of the area, in kebab case of lower-case letters and digits, for example `3d-stages`. */
  readonly area: string;
  /** The area in a few plain words. */
  readonly title: string;
  /** The code that belongs in the home. */
  readonly covers: string;
  /** The packages of the home. A planned home has no package yet. */
  readonly packages: readonly string[];
  /**
   * The repository of the home, as owner/name. The rules of the homes take the name under each owner of `OWNERS`,
   * so a move between the owners does not wait on this field.
   */
  readonly repo: string;
  /**
   * The other repositories that hold code of the home while it moves, as owner/name: the source or the target of the move.
   * The rule home-package does not break in them. Remove an entry when the move ends.
   */
  readonly alsoIn?: readonly string[];
  /**
   * The package names of the home that are not on npm yet. A name of a published or unpublished home is also in
   * `packages`. A planned home has no packages, so its names here are the planned names. The function `npmDrift` reads
   * each name of the map on npm.
   */
  readonly pending?: readonly string[];
  /** The state of the home. */
  readonly state: HomeState;
  /** More words that find the area in a search. */
  readonly words: readonly string[];
  /**
   * The names of the functions that only the home has: each is a regular expression of a whole name, for example `median(Of)?`.
   * The rule home-package of conventions breaks on a new function with such a name in another repository. Names that many
   * areas use (for example `parse` or `record`) are not signatures: they give false breaks.
   */
  readonly signatures?: readonly string[];
  /**
   * The functions that the home has as members of an export, for example `Color.mix`. The index of the exports has only
   * the names of a module, so it cannot tell them. The rule home-package breaks on a local copy with the name of a member.
   */
  readonly members?: readonly HomeMember[];
  /**
   * The modules that only the home imports at run time, for example `node:sqlite`. The rule home-module of conventions
   * breaks on a value import of such a module in another repository. An `import type` does not break.
   */
  readonly modules?: readonly string[];
  /** A note: the code that goes to another home, or a known split. */
  readonly note?: string;
}

/** The rule of the map. Each change and each review applies it. */
export const MAP_RULE: string =
  "Before you write a helper, find its home in this map. If the home does not have the function, add it to the home, in a pull request of the home repository. Do not make a local copy, a new package or a new repository for an area that has a home: that needs the maintainer. A home that is not on npm is used with workspace:* inside its own repository. In another repository, a github: specifier pinned to a commit works only for a package that keeps its built files in git. For any other package, wait for its first npm publish (ask the maintainer). If no area fits, ask the maintainer for a home before you write the code.";

/** The public homes. Each package that other code can use has one area. */
export const HOMES: readonly Home[] = [
  {
    area: "statistics",
    title: "Statistics",
    covers: "quantiles, medians, means, SD, bootstrap intervals, sign and permutation tests, Holm, Wilson, Brier, calibration, correlation, noise floors, fits of laws to values, likelihoods, mixtures, information gain and the expected value of an answer (the rank of questions by a loss)",
    packages: ["@mark1russell7/rigor-statistics"],
    repo: "mark1russell7/rigor",
    alsoIn: ["mark1russell7/algebra", "mark1russell7/math"],
    state: "published",
    words: ["stats", "quantile", "median", "mean", "percentile", "bootstrap", "interval", "confidence", "p-value", "brier", "wilson", "holm", "spearman", "kendall", "noise", "stddev", "variance", "resample", "resampling", "bonferroni", "regression", "histogram", "pvalue", "significance", "welch", "ttest", "mann", "whitney", "pearson", "correlation", "information gain", "expected value of an answer"],
    signatures: ["quantiles?", "percentiles?", "median(Of)?", "std[Dd]ev", "standardDeviation", "variance", "bootstrap(?:Median|Mean|Interval|Ci|CI|Quantile|Percentile|Ratio|Diff|Difference|Samples?|Resamples?)?", "wilson[A-Za-z0-9]*", "holm[A-Za-z0-9]*", "brier[A-Za-z0-9]*", "spearman[A-Za-z0-9]*", "kendall[A-Za-z0-9]*", "signTest", "pairedPermutation", "permutationTest", "noiseFloor", "iqr", "rankQuestions", "answerValue", "bayesRisk"],
  },
  {
    area: "random",
    title: "Seeded random and generated inputs",
    covers: "seeded random numbers, seeds from names, hashes for seeds, canonical JSON (RFC 8785) and content hashes (SHA-256, also of raw bytes and incremental over a stream of chunks), draws, input families with dimensions and ranges",
    packages: ["@mark1russell7/rigor-generators"],
    repo: "mark1russell7/rigor",
    alsoIn: ["mark1russell7/algebra", "mark1russell7/math"],
    state: "published",
    words: ["seed", "prng", "mulberry32", "fnv", "hash", "shuffle", "sample", "fixture", "generator", "random", "rng", "seeded", "xorshift", "splitmix", "latin", "hypercube", "saltelli", "sobol", "halton", "sampler", "canonical json", "canonical", "content hash", "sha256", "sha-256", "rfc 8785", "jcs", "stable stringify", "incremental hash", "streaming hash", "hash of bytes", "blob id"],
    signatures: ["mulberry32", "splitmix[A-Za-z0-9]*", "xorshift[A-Za-z0-9]*", "sfc32", "xoshiro[A-Za-z0-9]*", "fnv1a[A-Za-z0-9]*", "deriveSeed", "seededRandom", "seededRng", "makeRng", "createRng", "canonicalJson", "canonicalHash", "sha256Hex", "stableStringify", "canonicalStringify", "sha256Bytes", "sha256Stream", "incrementalSha256"],
  },
  {
    area: "bench",
    title: "Benchmarks and speed gates",
    covers: "the bench harness: a fresh process per case, the order turned each round, A/A pairs, the CPU model, paired-time records, speed gates, determinism gates, a probe of the memory bandwidth of a browser or of Node (entry /bandwidth: it predicts the tokens per second of a local language model)",
    packages: ["@mark1russell7/rigor-bench"],
    repo: "mark1russell7/rigor",
    state: "published",
    words: ["benchmark", "harness", "timing", "perf", "gate", "paired-time", "a/a", "warm-up", "bench", "measure", "timer", "stopwatch", "profile", "elapsed", "hrtime", "determinism", "deterministic", "baseline", "ratchet", "threshold", "bandwidth", "memory bandwidth"],
    note: "The entry /fresh runs each arm of each pair in a fresh process, and the entry /supervise stops a case that passes its time budget. Four repositories still have parts of a harness of their own (vex, packing, highways, layout-stack). The repository typeset uses the shared harness. Do not grow a local harness: the shared one replaces them.",
  },
  {
    area: "capacity",
    title: "Performance and capacity models",
    covers: "the cost of one request in CPU time, memory, garbage collection time, event-loop lag and network bytes, as laws over each load variable (request rate, size and duration, concurrency, heap size, process age), for Node, the service runner and each app; the knee of each law; the scale rule of a service (the load at which it needs one more instance, and the memory and CPU of each instance), with intervals",
    packages: ["@mark1russell7/capacity"],
    repo: "mark1russell7/capacity",
    state: "published",
    words: ["capacity", "scalability", "scale rule", "saturation", "utilization", "queueing", "knee", "autoscale", "cost per request", "usl", "overhead", "sizing"],
    note: "It holds the models and the rules, not the measurement: runs go through rigor-bench, fits through rigor-statistics, load schedules through rigor-chaos, event-loop lag through @mark1russell7/lag. Timed runs are in CI only. The scale rule of a service feeds its IaC.",
  },
  {
    area: "test-generation",
    title: "Test helpers and test generation",
    covers: "property tests on fast-check, pairwise and covering arrays, metamorphic relations, chaos and load schedules, shared test fixtures, the capture of the OpenTelemetry SDK and the propagation gate for tests, mutation testing and coverage (@mark1russell7/rigor-mutation and the reusable workflow reusable-mutation.yml of template)",
    packages: ["@mark1russell7/rigor-testkit", "@mark1russell7/rigor-chaos", "@mark1russell7/rigor-proxy", "@mark1russell7/rigor-mutation"],
    repo: "mark1russell7/rigor",
    state: "published",
    words: ["test", "testing", "property", "fast-check", "arbitrary", "pairwise", "metamorphic", "chaos", "load", "fake", "fastcheck", "covering", "combinatorial", "fault", "injection", "soak", "stress", "throughput", "shrink", "capture", "in-memory", "exporter", "testkit", "propagation", "propagation gate", "mutation", "mutant", "stryker", "coverage"],
    note: "rigor-testkit has model-based tests on fast-check, the capture of the OpenTelemetry SDK for tests (captureTelemetry, entry /otel), the propagation gate (entry /propagation) and a scripted HTTP server with a wire record of each reply (entry /http). rigor-chaos has seeded fault plans (delay, cut, reset, split frame, reorder, duplicate, stall) as data, next to its load schedules. rigor-proxy applies a plan to TCP, WebSocket and HTTP streams and records each fault. Pairwise and covering arrays and metamorphic relations are planned in mark1russell7/rigor. @mark1russell7/vex-testkit is only for Vex domains. A fake shell for tests is in @procedures/shell.",
  },
  {
    area: "exact-math",
    title: "Expressions and exact arithmetic",
    covers: "expression documents, exact rationals, floats with error bounds, intervals, robust geometric predicates (orientation, in-circle, segment intersection), exact linear algebra over rationals (solve, rank, null space) and linear programs (an exact simplex, lexicographic objectives, a certificate with each result: a dual, a Farkas ray or an unbounded direction); integers and primes (@mark1russell7/integer): modular arithmetic on bigint (modpow, inverse, CRT), sieves, primality tests (BPSW), prime certificates (Pocklington, Lucas) and fast exact convolution (NTT)",
    packages: ["@mark1russell7/predicates", "@mark1russell7/rational", "@mark1russell7/expression", "@mark1russell7/linear", "@mark1russell7/integer"],
    pending: ["@mark1russell7/expression"],
    repo: "mark1russell7/algebra",
    state: "published",
    words: ["math", "arithmetic", "rational", "bigint", "interval", "error bound", "predicate", "orientation", "segment intersection", "symbolic", "exact", "linear program", "linear programming", "simplex", "lexicographic", "matrix", "linear algebra", "gaussian elimination", "farkas", "integer", "prime", "primality", "modular arithmetic", "modpow", "modular inverse", "chinese remainder", "crt", "sieve", "bpsw", "pocklington", "lucas certificate", "ntt", "number theoretic transform", "convolution"],
    signatures: ["orient2d", "orient2dSign", "orientation", "inCircle", "incircle", "classifySegments", "modPow", "modInverse", "isProbablePrime"],
    note: "Statistics go to rigor-statistics, and geometry records go to layout-contract. A search over a strategy space goes to strategy-search, which can call linear for its linear parts. Integer programs (branch and bound) are planned in linear. There is no math package.",
  },
  {
    area: "external-solvers",
    title: "External math solvers",
    covers: "SAT solvers (CaDiCaL, kissat), nauty and GAP as adapters: argv through @procedures/shell and no shell, each solver out of process, so GPL tools stay outside our code; the pure writers and parsers of their formats (DIMACS CNF, graph6, GAP output) with no process; the check of each answer (a SAT model by evaluation, an UNSAT claim by its DRAT or LRAT proof)",
    packages: [],
    repo: "mark1russell7/client",
    pending: ["@procedures/sat"],
    state: "planned",
    words: ["sat", "sat solver", "satisfiability", "cadical", "kissat", "nauty", "graph isomorphism", "canonical labeling", "gap system", "group theory", "dimacs", "cnf", "graph6", "drat", "lrat", "unsat", "proof check", "solver"],
    signatures: ["parseDimacs", "writeDimacs", "toDimacs", "parseGraph6", "toGraph6"],
    note: "One package for each tool, @procedures/sat first. Integers and primes go to exact arithmetic (@mark1russell7/integer). The seed and the hash of each result record come from rigor-generators.",
  },
  {
    area: "units",
    title: "Amounts with units",
    covers: "amounts in typed units, exact conversion factors between units, the text of an amount with its unit (format gives $1,234.56 or 12.50 CHF, and formatOnScale gives 1.5 KiB)",
    packages: ["@mark1russell7/quantity"],
    repo: "mark1russell7/systems",
    state: "published",
    words: ["unit", "quantity", "duration", "bytes", "conversion", "money", "dollar", "dollars", "currency", "usd", "money text", "dollar text", "amount text", "format amount", "format bytes"],
    signatures: ["formatOnScale(Fast)?", "formatUnit"],
  },
  {
    area: "state-machines",
    title: "State machines and timers",
    covers: "state machines as data, closed forms of their timers, clocks (a real clock and a test clock, @mark1russell7/algebra/clock), civil time (the local time of an instant in an IANA time zone, calendar dates, the en-US text of a day in a zone: dayText gives Dec 3 or Thu, Dec 3, 2026, 2:05 PM, daily and weekly windows across midnight, the next boundary of a window), failure detection, recovery and trace replay",
    packages: ["@mark1russell7/algebra"],
    repo: "mark1russell7/systems",
    state: "published",
    words: ["state machine", "timer", "timeout", "heartbeat", "failover", "detection", "clock", "test clock", "fake clock", "time zone", "local time", "quiet hours", "daylight saving", "opening hours", "opening_hours", "date", "date format", "format date", "date text", "day text", "time text", "civil date", "calendar date", "schedule", "schedules", "schedule model", "holiday", "holidays", "open windows"],
    signatures: ["dayText", "formatDate", "formatDay"],
    note: "The npm name @mark1russell7/algebra is this package of systems, not the algebra repository. Planned: a schedule model (the open windows of a place by day, holidays and exceptions) on the entry /clock, and a parser of the OpenStreetMap opening_hours format into that model in a new entry. Planned: the entry /cron, the parse of a cron expression and its fire times in a zone. @procedures/schedule moves its own parser to it, and the schedule source of service uses it, so that one cron parser serves all. Workflows read their clocks and schedules from it: the triggers and the cron of stored programs are in the area workflows.",
  },
  {
    area: "service",
    title: "Services and servers",
    covers: "a service declared as data, its lifecycle and checks, jittered loops, backoff and retries, and concurrency on the clock of algebra: channels, select, tickers, time-outs, worker pools, pipelines, fan-in and fan-out (service); the arbiter of a level as data (local, dedicated or elected): one writer of a log, with an epoch for each new writer (entry /authority of service, planned); a service as a graph of typed nodes (clients, servers, routes, consumers and schedules): a type registry, the start and stop order from the edges, the dependencies that each handler gets and the readiness of each node, and one schedule source (a loop, a fixed rate or cron) with an overlap rule (the format service/2, planned); the HTTP, WebSocket and MCP host of procedures (peer)",
    packages: ["@mark1russell7/service", "@procedures/peer"],
    repo: "mark1russell7/systems",
    state: "published",
    words: ["server", "http server", "lifecycle", "shutdown", "health", "loop", "backoff", "retry", "jitter", "websocket", "channel", "select", "ticker", "worker pool", "pipeline", "fan-in", "fan-out", "concurrency", "arbiter", "single writer", "epoch", "fencing token", "leader election", "service graph", "dependency injection", "readiness", "liveness", "start order", "fixed rate", "schedule source"],
    signatures: ["exponentialBackoff", "backoffDelay", "withRetry", "retryWithBackoff", "withJitter"],
    note: "A server package is made with the template preset service. @procedures/peer is in mark1russell7/client. The graph check and the layers of a service graph come from the entry ./dag of collections. The timer of a service is a schedule source here: the scheduler home is for work on shared resources, and the cron parse comes from algebra (entry /cron).",
  },
  {
    area: "procedures",
    title: "Typed calls and MCP tools",
    covers: "procedures as data: one typed call model in process, over HTTP, WebSocket, CLI and MCP, with streaming and middleware",
    packages: ["@procedures/client", "@procedures/mcp-server", "@procedures/compiler"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["rpc", "procedure", "mcp", "tool", "middleware", "api client"],
    note: "The event bus (events.subscribe) is at most once: a durable event goes to the event log (@procedures/eventlog). Planned: @procedures/pages in mark1russell7/client, the procedures components.* and pages.* as a thin wrapper of the catalog of splay and of render-page, with a store adapter as a parameter. The core of document versions and proposals stays out of it: it is the entry /versions of coeval.",
  },
  {
    area: "eventlog",
    title: "Event logs and streams",
    covers: "durable events as data: the envelope (CloudEvents 1.0 with the workspace, the partition key, the position, the trace context and the causation and correlation ids), the catalog of event types as data (schema versions, key fields, owner, the producers that can append each type, scope rule, retention rule); the log on the typed event logs of @mark1russell7/sqlite, one table for each file; append, read from a position, consumer positions with ack, at-least-once delivery; later the follow as a streaming procedure on @procedures/peer, the idempotence helper, dead letters as data, the outbox of a producer and the retention sweep",
    packages: ["@procedures/eventlog"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["event log", "eventlog", "event stream", "event sourcing", "durable event", "cloudevents", "consumer position", "at least once", "at-least-once", "outbox", "dead letter", "partition key", "causation"],
    note: "The package is in mark1russell7/client. It is not telemetry (otel-sink), events inside one process (collections), the sync of collections (client-store) or alert formats (alerts). The access rule of each read is an input. Do not grow a local event log.",
  },
  {
    area: "files",
    title: "Paths and files on Node.js",
    covers: "the atomic write of a file and a rename with a retry for Windows (entry /atomic), paths, home folder expansion, a path inside a folder, finding a file up the folders, glob matching, file walks with excludes, archives (entry /archive: ZIP reading with inflateRaw, CRC and size limits; tar and gzip planned), URL paths (entry /url-path, no node: import: no end slash, a join, a path under a base path): plain functions on node: modules only, for each general package. @procedures/fs builds on them",
    packages: ["@mark1russell7/files"],
    repo: "mark1russell7/files",
    // The atomic write moves from @procedures/fs. Remove the entry when that package re-exports the functions of the home
    alsoIn: ["mark1russell7/client"],
    state: "published",
    words: ["path", "atomic", "rename", "home folder", "expand home", "find up", "glob", "walk", "inside folder", "posix path", "zip", "archive", "unzip", "inflate", "tar", "gzip", "url path", "end slash", "trailing slash", "base path"],
    signatures: ["expandHome", "findUp", "isInside", "globToRegExp", "matchesGlob", "readZipEntries", "withoutEndSlash", "joinUrlPath", "isUnderBase", "atomicWrite[A-Za-z0-9]*", "writeFileAtomic", "writeJsonAtomic", "writeAtomic"],
  },
  {
    area: "apps",
    title: "Apps as data",
    covers: "an app as a manifest (app/1): the parts that each app states and the powers that it uses (a page is one power); the checks of a manifest; the read of a manifest from a folder; the procedures apps.list, apps.read, apps.check and apps.save, with the store adapter as a parameter",
    packages: ["@procedures/apps"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["app", "apps", "app manifest", "app/1", "app builder", "low code", "no code", "app sdk", "installable app", "composable app", "mini app"],
    note: "The package @procedures/apps is in mark1russell7/client. The tables, views and workflows of an app stay in their own homes, and the manifest names them. Pages come from render-page, the catalog of components from splay, and versions and proposals from the entry /versions of coeval. Each call of an app runs with the rights that the needs of the app and the roles of the caller both give. A site keeps only its Apps page.",
  },
  {
    area: "access",
    title: "Access: roles, grants and the scope of each read",
    covers: "the rights of a principal (a user, a verified email, a group, each signed-in user, anyone) on a scope: access lists, owners, roles, grants, rights that imply other rights, conditions over a document, the policy of an app as data and the output filter of a host; the scope rule of each read procedure as data (by workspace, by role, owner only, public) and the check that fails a read with no rule; the needs of an app (the rights that it asks for) and the rights of each call, which the needs of the app and the roles of the caller both give (planned); the changes of members, roles and grants as procedures, each one checked by the same engine and kept as an event (planned)",
    packages: ["@procedures/access"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["access", "access control", "access list", "acl", "role", "roles", "grant", "grants", "rights", "permission", "permissions", "authorization", "rbac", "abac", "scope rule", "read scope", "scope of a read", "needs of an app", "app needs", "owner only"],
    note: "Who a person is, and the workspaces of that person, go to the area identity. The event of each change goes to the event log. A site keeps only its policy as data: do not grow a second engine of rights.",
  },
  {
    area: "identity",
    title: "Sign-in, people and workspaces",
    covers: "the sign-in of a person with GitHub, Google and passkeys, sessions, agent tokens, and a request hook that gives the principal of each call (@procedures/better-auth); people and workspaces as records (planned): a person with their emails and groups, the workspaces and their members, invites and guests, the workspace of each call, with the store adapter as a parameter",
    packages: ["@procedures/better-auth", "@procedures/people"],
    repo: "mark1russell7/client",
    pending: ["@procedures/people"],
    state: "published",
    words: ["sign-in", "sign in", "signin", "login", "logout", "session", "passkey", "webauthn", "authentication", "identity", "user", "users", "people", "person", "member", "members", "workspace", "workspaces", "invite", "guest", "agent token"],
    note: "The package @procedures/people is planned in mark1russell7/client. The rights of each person go to the area access. The OAuth 2.0 client-credentials tokens of a call to the API of others stay in polite-crawler. A site keeps only its sign-in page.",
  },
  {
    area: "datastores",
    title: "Datastores and their catalogs",
    covers: "the catalog of a store as data (tables, columns and links with stable ids), the typed changes of a catalog, the adapter contract with its capability list, the contract tests, the planner that splits a query between a store and the core, and the adapters of SQLite, document stores and graph stores",
    packages: ["@procedures/datastore"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["datastore", "datastores", "catalog of a store", "store catalog", "store adapter", "adapter contract", "capability list", "contract tests", "planner", "document store", "graph store", "mongo", "mongodb"],
    note: "The package @procedures/datastore is in mark1russell7/client. The query document and the versions are in coeval (entries /query and /versions). The collections are in @procedures/collections, and their storages and sync in the area sync. The settings, transactions and migrations of SQLite stay in @mark1russell7/sqlite. The kinds are an add-on of the ontology. Do not grow a local schema registry.",
  },
  {
    area: "tables",
    title: "The store of tables, and queries over it",
    covers: "tables as data: a catalog of tables with typed columns (with units), keys, the workspace of each row and the source of each row (the commit, the run, the time); the rows in a standard SQL engine (SQLite first, DuckDB later), not an engine of ours; the procedures tables.list, tables.read, tables.query and tables.change, with the store adapter as a parameter; a query is a query/1 document of coeval, compiled to SQL, with the reference evaluator of coeval as the oracle of a differential test; derived columns as vex formulas; a stored query with its result as the record of a decision",
    packages: [],
    repo: "mark1russell7/client",
    pending: ["@procedures/tables"],
    state: "planned",
    words: ["table", "tables", "tables store", "store of tables", "table store", "relational", "relational algebra", "rows", "columns", "schema catalog", "sql", "query", "queries", "saved query", "saved view", "stored query", "group by"],
    note: "The package @procedures/tables is planned in mark1russell7/client. The query/1 document, its checks and its evaluator are in coeval (entry /query): do not grow a second query language. The files under the store come from @mark1russell7/sqlite, kinds and their schemas from ontology, units from quantity, formulas from vex. The access rule of each read comes from the area access, and the local copy from the area sync. The repository holds the schema and sample data only: the data of each user stays in their store.",
  },
  {
    area: "sync",
    title: "Offline use and sync of collections",
    covers: "collection storages with one interface: in memory, a JSON file, IndexedDB, SQLite with a change log, the collection procedures of a server (ApiStorage) and a local cache with a remote copy (HybridStorage); the local copy of a browser app with reactive queries (SignalDB); the program store of procedures as data; edits and drafts with no network that sync when the network comes back, and the merge rule of each data shape (by field, by row, a set that only grows) (planned)",
    packages: ["@procedures/store", "@procedures/signaldb"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["sync", "synchronize", "offline use", "offline edits", "offline drafts", "local first", "local-first", "local copy", "hybrid storage", "collection storage", "indexeddb", "signaldb", "reconnect", "drafts"],
    note: "The folder client-store of mark1russell7/client holds @procedures/store, and SqliteStorage is in @procedures/sqlite. The offline shell of a built site (manifest and service worker) stays in site-pages (entry /offline). Versions, proposals and their conflict rule come from coeval (entry /versions). Durable events go to the event log. Boards and stock keep their collections on it: do not grow a second store.",
  },
  {
    area: "comments",
    title: "Comments and threads",
    covers: "comments as records: a comment on a target (a document, a row of a table, a node, a range of text, a point on a board) by the id of the target and a JSON Pointer; threads of replies, resolve and reopen, edits with their history, mentions, reactions, the read and unread mark of each person; the procedures comments.list, comments.add, comments.edit and comments.resolve, with the store adapter as a parameter",
    packages: [],
    repo: "mark1russell7/client",
    pending: ["@procedures/comments"],
    state: "planned",
    words: ["comment", "comments", "thread", "threads", "reply", "replies", "mention", "mentions", "reaction", "resolve comment", "discussion", "annotation", "unread"],
    note: "The package @procedures/comments is planned in mark1russell7/client. The core names no app. Each comment has the rights of its target (the area access), each change is an event of the event log, a mention sends a notice through @procedures/notify, the word search comes from plain-text (entry /bm25), and the store and sync from the area sync.",
  },
  {
    area: "presence",
    title: "Presence and shared edits",
    covers: "who is on a document now: a heartbeat of each person with a time-out, their view, cursor and selection, and typing marks; the live stream of presence and of the changes of a shared document on @procedures/peer (WebSocket), with a mailbox and a long poll as the fallback; shared edits: the typed changes of many people on one document, put in order and merged live by the change algebra of its type",
    packages: [],
    repo: "mark1russell7/client",
    pending: ["@procedures/presence"],
    state: "planned",
    words: ["presence", "online now", "who is online", "cursor", "live cursor", "shared cursor", "selection", "typing", "shared edits", "co-editing", "collaborative editing", "multiplayer", "awareness", "live edits"],
    note: "The package @procedures/presence is planned in mark1russell7/client. Presence is not durable: it does not go to the event log. The change algebra and the conflict rule come from coeval (entry /versions), failure detection and time-outs from algebra, the rights of each viewer from the area access. Calls with audio and video stay in rtc.",
  },
  {
    area: "backups",
    title: "Content-addressed storage and backups",
    covers: "a content-addressed blob store (the id of a blob is the SHA-256 of its bytes) with store adapters (a local folder, the S3 API: Backblaze B2 first); snapshots of a folder or a stream as a manifest of blob ids, sizes and times; encryption of each blob and of the manifest with a key given as input (AES-256-GCM); replication of a store to a second store; retention rules as data (keep daily, weekly, monthly); restore; the verify check: each manifest entry has its bytes in each copy, with the right hash. The core names no app and no data kind",
    packages: ["@mark1russell7/backup"],
    repo: "mark1russell7/backup",
    state: "published",
    words: ["backup", "backups", "off-site copy", "offsite", "snapshot", "restore", "retention", "replicate", "replication", "content addressed", "content-addressed", "blob store", "manifest", "s3", "b2", "backblaze", "encrypt at rest", "verify copy"],
    note: "Hashes come from rigor-generators, the loop from @mark1russell7/service, fetches of the S3 API through polite-crawler/api. Media documents use its blob store. Each app backup moves its upload and its encryption onto it, and keeps its own schedule and its own data rules. Keys are input data: the repository holds no key.",
  },
  {
    area: "media-documents",
    title: "File uploads and media documents",
    covers: "uploads as media documents: a small JSON record with a table of its files (`$media`: an id that is the SHA-256 of the bytes, a JSON Pointer into `$data`, the type, the size and a state: pending, partial, complete, embedded or linked), stored at once; then each missing file streams in parallel, in chunks that resume after a cut; a content-addressed blob store; the procedures on @procedures/peer",
    packages: [],
    repo: "mark1russell7/client",
    state: "planned",
    words: ["upload", "uploads", "file upload", "media", "media document", "attachment", "blob", "blob store", "content addressed", "chunk", "chunked upload", "resumable upload", "multipart", "sha-256 id"],
    note: "Hashes come from rigor-generators. The content-addressed blob store and its store adapters come from the home backups (mark1russell7/backup). Do not grow a local upload.",
  },
  {
    area: "system-io",
    title: "Files, commands, git, GitHub and npm",
    covers: "file and JSON writes as procedures, globs, safe commands with argv and no shell, git, the GitHub CLI and API, npm registry lookups and the use measures of a package (weekly downloads, dependents from deps.dev, jsDelivr hits, each a pure request builder and extractor with the fetch as a parameter), HTTP requests, the frame and CSP rules of a response, JSON, YAML and CSV, environment variables",
    packages: ["@procedures/fs", "@procedures/shell", "@procedures/git", "@procedures/gh", "@procedures/npm", "@procedures/http", "@procedures/json", "@procedures/env"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["file", "write", "spawn", "exec", "shell", "command", "github", "registry", "fetch", "yaml", "csv", "env"],
    note: "The plain path, glob and walk functions and the replacement of a file in one step go to the area files (mark1russell7/files). These packages wrap them as procedures.",
  },
  {
    area: "package-id",
    title: "Package identities and versions",
    covers: "package URLs (purl): parse, format and normalize for each type of the purl spec (npm, PyPI, Maven, Go, Cargo, NuGet, gem, Debian, RPM, Docker, GitHub and the rest); version ranges as data (vers); the version order of each ecosystem (SemVer, PEP 440, Maven, Debian, RPM, Go); the map between the ecosystem names of OSV, purl and each registry: plain functions with no fetch",
    packages: ["@mark1russell7/package-id"],
    repo: "mark1russell7/package-id",
    state: "published",
    words: ["purl", "package url", "package id", "package identity", "vers", "version range", "version order", "semver", "pep 440", "maven version", "debian version", "rpm version", "ecosystem", "osv ecosystem"],
    note: "Registry lookups stay in @procedures/npm. The purl.ts of the alerts source-osv moves to it.",
  },
  {
    area: "headless-browser",
    title: "Headless browser runs",
    covers: "finding the browser of the system and its profiles, reading the bookmark files of a profile, a headless run with argv, a temporary profile, a time limit and a signal, and its output: PDF files, screenshots in PNG or JPEG, page text",
    packages: ["@procedures/browser"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["browser", "chromium", "chrome", "headless", "bookmark", "bookmarks", "chrome profile", "screenshot", "pdf", "print", "png", "jpeg", "puppeteer", "playwright"],
    signatures: ["findBrowser", "renderScreenshot"],
    note: "@procedures/browser is in mark1russell7/client, and @procedures/pdf depends on it.",
  },
  {
    area: "ocr",
    title: "Text of scanned pages and images (OCR)",
    covers: "the text of a page: the text layer of a PDF page first (pdftotext), and OCR only for a page with no text layer; OCR of an image or a PDF page with a local engine as an adapter (tesseract first, with argv and no shell), a PDF page to an image (pdftoppm or a headless browser run); each line and word with its text, a confidence from 0 to 1 and its box; the pure parser of the engine output with no process; finding the engine on the host",
    packages: [],
    repo: "mark1russell7/client",
    state: "planned",
    words: ["ocr", "scan", "scanned", "scanned pdf", "tesseract", "pdftotext", "pdftoppm", "text layer", "image text", "text recognition", "confidence"],
    note: "The package @procedures/ocr is planned in mark1russell7/client. Commands go through @procedures/shell, boxes come from geometry (layout-contract), the page images from browser runs. The core names no kind of document.",
  },
  {
    area: "speech",
    title: "Speech to text, transcripts and voices",
    covers: "the text of a recording: speech to text with a local engine as an adapter (whisper.cpp first, with argv and no shell), in batch and as a live stream of chunks; a transcript as data: each segment with its speaker, start, end, text and a confidence from 0 to 1; one track for each speaker, merged by time; the pure parser of the engine output with no process; finding the engine and its model files on the host; a voice (text to speech) with a local engine as an adapter, as an audio stream for an agent in a call, a GPL engine only out of process",
    packages: ["@procedures/speech"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["speech", "speech to text", "transcript", "transcription", "transcribe", "whisper", "whisper.cpp", "diarization", "text to speech", "tts"],
    signatures: ["parseWhisperJson", "whisperArgs", "mergeTracks", "transcriptText"],
    note: "The package @procedures/speech is in mark1russell7/client: the batch transcript, the parser, the merge of tracks and the engine find. The live stream and the voice are planned. Commands go through @procedures/shell, the audio comes from the media documents home, a long transcript is split by plain-text (entry /passage). The core names no kind of call or meeting: the call room of the site is its first user.",
  },
  {
    area: "rtc",
    title: "Real-time calls (WebRTC)",
    covers: "calls in the browser between people and agents: the signal model as data (hello, offer, answer, candidate, bye), perfect negotiation (the polite and the impolite peer) as a pure state machine with no browser, a peer mesh on RTCPeerConnection with its media tracks (entry /browser), the relay of signals as procedures on @procedures/peer (a room, its members, a mailbox with a long poll), the ICE servers as input data",
    packages: ["@procedures/rtc"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["webrtc", "video call", "peer connection", "rtcpeerconnection", "signaling", "signalling", "ice candidate", "ice server", "stun", "perfect negotiation", "peer mesh", "call room"],
    signatures: ["startCall", "isPolite", "rtcRelayProcedures"],
    note: "The package @procedures/rtc is in mark1russell7/client. The recording of each track goes to the media documents home, the transcript to speech, the room rules (who may join) stay in the app. The core names no kind of meeting: the call room of the site is its first user.",
  },
  {
    area: "notifications",
    title: "Push, text and voice notifications",
    covers: "the request builder and the response extractor of each notification service, with the fetch as a parameter: ntfy, Pushover (the emergency priority with retry and expire, receipts, cancel), Twilio (text messages and voice calls); the send procedure",
    packages: ["@procedures/notify"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["notify", "notification", "push", "push notification", "pushover", "ntfy", "twilio", "sms", "text message", "voice call", "critical alert"],
    signatures: ["sendNotification", "callPushover", "pushoverSendRequest", "extractPushoverReceipt"],
    note: "@procedures/notify is in mark1russell7/client. ntfy and Pushover are on npm (Pushover since 0.56.0, entry /pushover). Twilio is planned. The rules of who gets what and when (rank, route, escalate) go to the area alerts.",
  },
  {
    area: "kubernetes",
    title: "Kubernetes operations and cluster watch",
    covers: "Kubernetes commands as procedures: kubectl and helm as adapters (argv through @procedures/shell, no shell), the pure parsers of their JSON output with no process; the request builders of the Kubernetes API with the fetch as a parameter (get, list, apply, delete, and a watch as a stream of events); the records of a cluster as data (nodes, namespaces, workloads, pods, services, their state and events); the pure writers of manifests from records (NetworkPolicy, Role and RoleBinding). The steps of a workflow and a live map of a cluster use these records",
    packages: [],
    repo: "mark1russell7/client",
    state: "planned",
    words: ["kubernetes", "k8s", "kubectl", "helm", "kubeconfig", "pod", "pods", "deployment", "namespace", "networkpolicy", "rbac", "cluster watch", "live cluster map", "k3s"],
    note: "The package @procedures/kube is planned in mark1russell7/client. Test clusters with faults stay in @mark1russell7/kind (the network labs). The watch is a stream on @procedures/peer. The live map maps the records to the marks of visuals. A source of stack-feeds uses this package for the live parts of a cluster in a system stack. The kubeconfig and its credentials are input data, and the records hold no secret. It acts only on the clusters that its user owns or names.",
  },
  {
    area: "desktop",
    title: "Desktop apps on Electron",
    covers: "the safe defaults of the main process: the content security policy, window options with sandbox and context isolation, navigation and window-open rules, permission denial, the app:// protocol that serves a folder, Chromium net error codes, typed IPC checks",
    packages: ["@mark1russell7/desktop"],
    repo: "mark1russell7/desktop",
    alsoIn: ["mark1russell7/template", "mark1russell7/pairrank"],
    state: "published",
    words: ["electron", "desktop", "csp", "content security policy", "ipc", "preload", "browserwindow", "app protocol"],
    note: "The electron preset of template-cli still generates these functions in each app. Its next step is to import the package.",
  },
  {
    area: "cli",
    title: "Command-line arguments",
    covers: "argument parsing and the help text of command-line tools, from a schema",
    packages: [],
    repo: "mark1russell7/client",
    state: "planned",
    words: ["argv", "arguments", "flags", "options", "parser", "help text", "command line"],
    signatures: ["parseArgs", "parseArgv"],
    note: "Nine hand-written parsers exist. Until the library is ready, use @procedures/cli-run or keep the parser small.",
  },
  {
    area: "data-structures",
    title: "Collections and graphs of dependencies",
    covers: "lists, deques, maps, trees and heaps; DAGs, cycles, topological order, strongly connected components, the minimum hitting set (the vertex cover of a hypergraph); integer range sets (RangeSet: normalize, add, remove, the missing ranges, a chunk plan on a grid); the typed event emitter that evented collections use, for events inside one process (a durable event goes to the event log, @procedures/eventlog). @procedures/collections and @procedures/dag are the same code as procedures: new code goes to @mark1russell7/collections",
    packages: ["@mark1russell7/collections", "@procedures/collections", "@procedures/dag"],
    repo: "mark1russell7/collections",
    state: "published",
    words: ["list", "queue", "deque", "heap", "tree map", "graph", "dag", "topological", "cycle", "strongly connected", "hitting set", "vertex cover", "hypergraph", "event emitter", "emitter", "listener", "subscribe", "unsubscribe", "range set", "interval set", "missing ranges", "chunk plan", "byte ranges", "time windows", "stop order"],
    signatures: ["topoSort", "topologicalSort", "toposort", "topoOrder", "detectCycles?", "findCycles?", "missingRanges", "normalizeRanges", "chunkPlan"],
    note: "Planned: the order of stops with time windows (a route over a matrix of travel times, where each stop has its open windows and a service time). The travel times come from @procedures/geo, the open windows from the schedule model of algebra.",
  },
  {
    area: "optional",
    title: "Optional values and results",
    covers:
      "a value that is present or absent, and Result, a value or an error (1.2.0), with the functor and monad laws; typed reads of unknown values (entry /read, 1.5.0): the record check isRecord, field readers that give undefined on a wrong type, decoders that give a Result with the path of the bad field; the check of a value against a JSON Schema of draft 2020-12, with the same Result and path of the bad field (entry /schema, planned)",
    packages: ["@mark1russell7/optional"],
    repo: "mark1russell7/optional",
    state: "published",
    words: ["option", "maybe", "some", "none", "monad", "functor", "result", "either", "error", "guard", "isRecord", "isObject", "field", "decode", "unknown", "narrow", "json schema validation", "draft 2020-12"],
    signatures: ["isRecord", "isPlainObject", "isPlainRecord", "isObjectRecord", "recordOf", "readRecord", "decodeRecord", "numberOf", "textOf", "booleanOf", "fieldOf"],
    note: "@mark1russell7/render-optional is a second copy. It moves to @mark1russell7/optional. About 18 repositories have their own isRecord or isObject: they move to the entry /read.",
  },
  {
    area: "geometry",
    title: "Geometry and layout records",
    covers: "points, boxes, segments, tolerances, space-filling curves (Hilbert, Moore, Morton) on a grid, 3D points, boxes and transforms (planned), the input and record formats of the layout engines, converters",
    packages: ["@mark1russell7/layout-contract"],
    repo: "mark1russell7/layout-contract",
    state: "published",
    words: ["point", "rect", "box", "segment", "polygon", "tolerance", "overlap", "intersection", "bounds", "curve", "space-filling", "hilbert", "moore", "morton", "z-order"],
    signatures: ["segmentsIntersect", "segmentsCross", "segmentIntersection", "segmentsIntersection", "boxesOverlap", "rectsOverlap", "rectsIntersect", "pointInPolygon", "distanceToSegment", "pointSegmentDistance", "hilbertRank", "hilbertIndex", "hilbertCell", "d2xy", "xy2d", "mortonIndex", "mortonCode", "pointInRings?", "signedArea", "ringArea", "polygonArea", "ringDistance", "distanceToRing", "ringCentroid", "clipRing"],
    note: "Exact predicates go to algebra. @mark1russell7/vex-domains has 2D vectors for Vex formulas only.",
  },
  {
    area: "geography",
    title: "Places on the Earth",
    covers: "WGS84 points (latitude and longitude), great-circle distance and bearing, the destination from a point, a point in a polygon on the Earth, polygon overlap, buffers, bounding boxes, geohash, GeoJSON, the simplification of regions, map projections (planned entry /projection: WGS84 to a plane and back, Web Mercator and a local projection for a small area, the scale factor at a point): plain functions",
    packages: ["@mark1russell7/geo"],
    repo: "mark1russell7/geo",
    alsoIn: ["mark1russell7/client"],
    state: "published",
    words: ["geo", "geography", "latitude", "longitude", "lat lon", "wgs84", "great circle", "haversine", "bearing", "geohash", "geojson", "nearby", "radius km", "projection", "mercator", "web mercator"],
    signatures: ["greatCircleKm", "haversine[A-Za-z0-9]*", "geohash", "encodeGeohash", "decodeGeohash", "initialBearing"],
    note: "@procedures/geo wraps it as procedures with the geocoding, the routes and the map tiles, and its greatCircleKm and geohash move to it. Points, boxes and polygons on a plane go to geometry (layout-contract). The render of a map goes to cartography.",
  },
  {
    area: "cartography",
    title: "Maps for print and screen",
    covers: "a map as data: a frame (a box, a scale and a paper size), layers (a filter and a style for each), black-and-white print styles (dashes and hatches), the render to SVG, a scale bar, a north arrow and the attribution of each source with its license; add-ons for a topic (a layer set and a style), the first is emergency maps (shelters and evacuation zones)",
    packages: ["@mark1russell7/cartography"],
    repo: "mark1russell7/cartography",
    state: "published",
    words: ["cartography", "print map", "map render", "map svg", "scale bar", "north arrow", "map style", "map layer", "openstreetmap render", "evacuation map"],
    note: "The core names no topic. Projections and simplification come from geo. The fetches of OpenStreetMap and official layers are in @procedures/geo, through polite-crawler. Label widths come from typeset.",
  },
  {
    area: "strategy-space",
    title: "Strategy spaces and grammars",
    covers: "a strategy space as data (stages, options, typed params, constraints), config checks and config ids, counts, grids and seeded samples of a space, the operator format strategy-operators/1, combinators as terms (portfolio, sequence, fallback, product), the distinctness gate",
    note: "The strategy catalog stays in layout-contract. Engines, records and probes stay in the contract and the engines.",
    packages: ["@mark1russell7/strategy-space"],
    repo: "mark1russell7/strategy-space",
    state: "published",
    words: ["strategy grammar", "strategy combinator", "operator format", "config id", "space enumeration", "distinctness gate", "racing", "seeded config sample"],
  },
  {
    area: "search",
    title: "Search and optimization over a space",
    covers: "search over a strategy space: sweeps, genetic algorithms, many objectives and Pareto fronts, hard and soft constraints, a seed for each run, a record of each evaluation",
    packages: ["@mark1russell7/strategy-search"],
    repo: "mark1russell7/strategy-space",
    state: "published",
    words: ["optimizer", "optimize", "optimization", "genetic", "evolutionary", "pareto", "multi-objective", "sweep", "search", "annealing", "hill climb", "constraint solver", "tuning"],
    note: "It knows no domain. The local sweeps of the layout projects move to it.",
  },
  {
    area: "scheduler",
    title: "Scheduling work on shared resources",
    covers: "one scheduler engine: resources (workers, the tokens of each account, paid CI minutes, memory), a tree of queues with shares (a workspace, a focus area, an item), jobs with a size distribution, needs and dependencies, policies as data, one pure tick, the replay of a pick history, and a simulator (a Monte Carlo over the dependency graph: the value curve with bands, its velocity and acceleration, and the worth of each item by a run with it and a run without it)",
    packages: ["@mark1russell7/scheduler"],
    repo: "mark1russell7/scheduler",
    state: "published",
    words: ["scheduler", "scheduling", "fair share", "job queue", "queue tree", "pick history", "ci minutes", "multiqueue"],
    note: "Its users: a queue of workers first (with its multiqueue policy), then the shares of workspaces, the leases of headroom and runner-dispatch. Policy spaces come from strategy-space, the search over policies from strategy-search, fits from rigor-statistics, seeds from rigor-generators. Do not grow a local scheduler.",
  },
  {
    area: "market",
    title: "Products, offers and price history",
    covers: "a live catalog of products with the offers of many sellers, the price of each offer over time, trends, one adapter for each seller (the official API first); the supply resources of a buy list (water.*, food.*, fuel.*) and the cited facts of each product (calories, the cook water and time of a dry food, the fuel rate of a stove, the energy of a fuel)",
    packages: ["@mark1russell7/market", "@mark1russell7/market-sources"],
    repo: "mark1russell7/market",
    state: "published",
    words: ["price", "prices", "offer", "seller", "catalog", "product", "parts", "price history", "trend", "deal", "listing", "sku", "cooking fuel", "stove", "propane", "cook time", "store location"],
    note: "Fetches go through polite-crawler, live loops through @mark1russell7/service, trend statistics through rigor-statistics. Planned: a store record of a seller (its place as a WGS84 point of @mark1russell7/geo and its opening hours as the schedule model of algebra). The places of a user are input data.",
  },
  {
    area: "stock",
    title: "Stock with due dates",
    covers: "lots of items with their due dates, due rules as data (an add-on dataset gives the defaults of each kind of item), first expiring first out, rotation dates, the count of each item over time; the log of each change is an append-only collection",
    packages: ["@mark1russell7/stock"],
    repo: "mark1russell7/stock",
    state: "published",
    words: ["stock", "inventory", "lot", "lots", "expiry", "expiration", "due date", "shelf life", "best before", "fefo", "first expired first out", "rotation", "supplies"],
    note: "The core names no kind of item: the items and places of a user are input data. The FoodKeeper defaults are an add-on dataset with its license. The log is a collection on the sync engine of mark1russell7/client (client-store), not a second store. Prices come from market.",
  },
  {
    area: "cluster-design",
    title: "Computer cluster design",
    covers: "part classes and fit rules (socket, memory type, power supply), runner capacity, watts, heat, noise, the load of a design on each circuit (the circuit math comes from electrical), as formulas with units over a configuration",
    packages: ["@mark1russell7/cluster-design"],
    repo: "mark1russell7/cluster-design",
    state: "published",
    words: ["cluster", "hardware", "pc build", "socket", "psu", "watts", "runner capacity", "heat", "noise", "rack", "compatibility"],
    note: "It has no site facts and no prices: a site and part records are input data. Units come from quantity, roll-ups from Vex.",
  },
  {
    area: "ci-runners",
    title: "Self-hosted CI runners",
    covers: "a dispatcher of one-job runners: sources of queued jobs, trust rules as data, a provider that makes one machine for each job (Proxmox first)",
    packages: ["@mark1russell7/runner-dispatch"],
    repo: "mark1russell7/runner-dispatch",
    state: "published",
    words: ["runner", "self-hosted", "jit", "just-in-time", "ephemeral runner", "workflow_job", "dispatcher", "proxmox", "scale set", "garm", "arc"],
    note: "Loops go to @mark1russell7/service, the machine state machine to @mark1russell7/algebra. It has no site facts.",
  },
  {
    area: "system-stack",
    title: "System stacks, their risks, spend and copies",
    covers: "a system stack as data: each part (service, provider, account, host, network, power feed, person, secret) is a record with its needs and its failure domain; risks as queries over it (the parts whose failure stops a function, the failures a function survives, the chance that it works, a gate); the cost of each part with plans, prices and hard monthly limits (stack-spend), and spend options with their costs as intervals, the exact payment and balance of a loan and the choice of buys under a cash limit and a monthly limit (entry /capital of stack-spend: loan terms are input facts, never advice); OpenTofu files from the records with a cost gate before the files exist, and the resource schemas of each provider (from tofu providers schema -json) as data that check each field before the files exist (stack-tofu); the live lists of the parts from their sources, with a gate on old records (stack-feeds); the placement of the parts as a query, with the chance, the cost and the front of the two (stack-placement); the setup inside a host from the records, as typed steps in the order of the needs and a POSIX script that checks before it changes (stack-setup); stores, draws and converters (a device that changes one resource into another), with the endurance and the shortfall of each resource at each level of load, in stack-endurance: one query gives the battery minutes of a cluster and the days of water of a building; hazard cases as data, an add-on dataset (stack-hazards): the parts that each case cuts and the law of the duration of each cut, each with its source and license, or no read; the need rates of draws as data, an add-on dataset (stack-needs): the daily need of each person by age, sex and activity (food calories first, from the Dietary Guidelines for Americans; water next), each with its source and license, and the join of a buy list and a household into the draws of a layer",
    packages: ["@mark1russell7/system-stack", "@mark1russell7/stack-risk", "@mark1russell7/stack-spend", "@mark1russell7/stack-tofu", "@mark1russell7/stack-feeds", "@mark1russell7/stack-placement", "@mark1russell7/stack-setup", "@mark1russell7/stack-endurance", "@mark1russell7/stack-hazards", "@mark1russell7/stack-needs"],
    repo: "mark1russell7/system-stack",
    state: "published",
    words: ["endurance", "runtime", "shortfall", "hazard", "outage duration", "cut", "survival curve", "stores and draws", "battery runtime", "system stack", "redundancy", "single point of failure", "spof", "failure domain", "shared cause", "reliability", "spend cap", "monthly cap", "opentofu", "terraform", "infrastructure as code", "iac", "placement", "host setup", "provisioning", "inventory feed", "need rates", "daily calories", "water need", "dietary guidelines", "buy list"],
    note: "Market gives only the cited facts of each line of a buy list (calories, cook water and time, fuel rate, fuel energy). The cooking converter (dry food + water + fuel to food energy) is in stack-needs. The live records of a stack are input data: the repository holds the schema, the queries and sample data only. The hazard cases are reference data with sources, as the FoodKeeper defaults of stock: they name no person and no place, a regional law covers each region of its source, and the region of a user is input data. The fits of the duration laws come from rigor-statistics. The path queries (minimum hitting set, two-terminal reliability) come from @mark1russell7/collections. One catalog of layers in the core, shared with netdiag, is in work. The entry /availability of @mark1russell7/algebra gives its delay curves to stack-risk and is then deprecated.",
  },
  {
    area: "3d-stages",
    title: "3D stages and marks",
    covers: "the stage on three.js for any scene (camera and named views, picking, themes), the camera maths with no browser, the shared marks of the viewers (a point on a surface, a run along a wall, a heat map on a floor) and a globe of areas and places over time. Composable views: lenses with named knobs, a pure model, lanes and one shared timeline",
    packages: ["@mark1russell7/visuals"],
    repo: "mark1russell7/visuals",
    state: "published",
    words: ["3d", "three.js", "threejs", "webgl", "globe", "scene", "camera", "picking", "viewer", "marks", "markers", "heat map", "stage", "lens", "lanes", "timeline", "osi"],
    note: "Each viewer maps its records to these marks. 3D geometry records go to layout-contract. Points on the Earth and great circles go to geo. Planned: the 2D viewers of the data shapes (charts with bands, lanes, heat maps, flows, the table view of each shape) as catalog components, in an entry with no three.js import and a size budget. The kit charts of a site move to that entry one time.",
  },
  {
    area: "boards",
    title: "Drawing boards",
    covers: "a board document as data (shapes, arrows, text, sticky notes, layers), its checks and its typed changes (the change algebra of a board); its versions and proposals (a set of changes against a version that a person keeps or drops one by one) use the entry /versions of coeval",
    packages: ["@mark1russell7/board"],
    repo: "mark1russell7/board",
    state: "published",
    words: ["board", "whiteboard", "drawing", "diagram", "sticky note", "shapes", "arrows", "canvas", "proposal", "brainstorm", "flowchart"],
    note: "The core names no topic. Geometry comes from layout-contract, arrow routes from highways, the render from visuals and splay, the store and sync from the sync engine of mark1russell7/client (client-store, not a second store). A site keeps only its page and procedures.",
  },
  {
    area: "room-view",
    title: "3D room viewer",
    covers: "the core of a room model: rooms, walls, openings, placed objects and anchors, with no topic. Each topic is an add-on package in the same repository, with its records on the anchors, its checks, its Vex formulas and its marks: electrical first, then plumbing, light and sound. The add-ons do not know each other. The viewer maps the records to the marks of visuals",
    packages: ["@mark1russell7/room-view"],
    repo: "mark1russell7/room-view",
    state: "published",
    words: ["gltf", "room", "wall", "opening", "anchor", "add-on", "floor plan", "blender", "apartment model"],
    note: "3D geometry records go to layout-contract.",
  },
  {
    area: "electrical",
    title: "Electrical circuits and loads",
    covers: "circuits, breakers, outlets and loads as data, the continuous-load check, and the formulas with units from quantity. The root entry has no browser. The entry /add-on is the add-on of room-view, the entry /marks has the marks of a room, and the entry /schema reads a layer from JSON",
    packages: ["@mark1russell7/electrical"],
    repo: "mark1russell7/room-view",
    state: "published",
    words: ["electrical", "circuit", "breaker", "outlet", "load", "amps", "volts", "panel", "wiring"],
    note: "It is the first add-on of room-view. cluster-design takes the load of each circuit from it.",
  },
  {
    area: "packing",
    title: "Rectangle packing",
    covers: "shelf, guillotine, skyline and max-rects strategies, push cascades, measures of a placement",
    packages: ["@mark1russell7/packing"],
    repo: "mark1russell7/packing",
    state: "published",
    words: ["pack", "bin packing", "placement", "rectangles", "fill"],
  },
  {
    area: "edge-routing",
    title: "Edge routing",
    covers: "edge routers for node-link diagrams: trunks, bundles, plugs and zoom levels",
    packages: ["@mark1russell7/highways"],
    repo: "mark1russell7/highways",
    state: "published",
    words: ["edge", "route", "bundle", "path", "orthogonal", "spline"],
  },
  {
    area: "graph-layout",
    title: "Graph and tree layout",
    covers: "a layout for each container of a graph or tree, with boxes and routed edges for any renderer",
    packages: ["ireko"],
    repo: "mark1russell7/ireko",
    state: "published",
    words: ["layout", "tree layout", "radial", "force", "hierarchy", "container"],
  },
  {
    area: "text",
    title: "Text measurement and line breaking",
    covers: "Unicode segmentation, text widths from font tables, line breaking, incremental relayout after edits",
    packages: ["@mark1russell7/typeset"],
    repo: "mark1russell7/typeset",
    state: "published",
    words: ["string", "unicode", "grapheme", "font", "width", "measure text", "line break", "wrap", "hyphen"],
    signatures: ["graphemes", "segmentGraphemes", "wrapText", "breakLines", "measureText", "textWidth", "stringWidth"],
    note: "Plain string helpers (escaping, case, padding, templates, English word forms) go to the area plain-text (mark1russell7/text).",
  },
  {
    area: "plain-text",
    title: "Plain text helpers",
    covers: "escaping for HTML, attributes, regular expressions and Markdown, case conversion, padding and truncation, templates, English word forms (plurals, lists), the text of a thrown value (it never throws), the redaction of known secrets in a text (the raw form, the URL form and the Basic form), a printer of lines and tables to injected streams (entry /print: the output of a CLI for a person; a diagnostic goes to a log record of otel-ts), a BM25 search of a set of texts with no index server (entry /bm25), a strict base64 and base64url codec (entry /base64, planned), a class-name join (entry /class-names). Escaping comes first",
    packages: ["@mark1russell7/text"],
    repo: "mark1russell7/text",
    state: "published",
    words: ["escape", "word search", "count", "html escape", "case", "camel case", "kebab case", "pad", "truncate", "template", "plural", "slug", "redact", "secret", "mask", "error message", "thrown value", "printer", "cli output", "status line", "console", "bm25", "text search", "full-text search", "ranking", "retrieval", "base64", "base64url", "codec", "class names", "classnames", "cx", "clsx"],
    signatures: ["escapeHtml", "escapeAttribute", "escapeRegExp", "escapeMarkdown", "kebabCase", "camelCase", "pascalCase", "snakeCase", "pluralize", "redactSecrets", "errorMessage", "createPrinter", "toBase64", "fromBase64", "encodeBase64", "decodeBase64", "base64Encode", "base64Decode", "classNames"],
    note: "The entry /vector (the cosine rank of embedding vectors and the fusion of ranks) moves to the area vectors (mark1russell7/vectors), because it works on any vectors, not only on texts. BM25 stays here, because it reads the words of a text.",
  },
  {
    area: "vectors",
    title: "Dense vectors and nearest-neighbour search",
    covers: "embedding vectors of any source (texts, images, the nodes of a graph) as data: unit vectors, distances (cosine, dot product, Euclidean), 8-bit codes with one scale for each vector, the exact rank by a flat scan with a top-k heap, an approximate index (HNSW) for the larger rungs with a recall gate against the exact rank, the fusion of ranks (reciprocal rank fusion, also of a BM25 rank), and index formats that hold the id of the model and the count of numbers, so that a query from another model is refused. Plain functions with no I/O: a model outside gives the vectors",
    packages: [],
    repo: "mark1russell7/vectors",
    alsoIn: ["mark1russell7/text"],
    pending: ["@mark1russell7/vectors"],
    state: "planned",
    words: ["vector", "vectors", "embedding", "embeddings", "vector index", "vector search", "semantic search", "search by meaning", "nearest neighbour", "nearest neighbor", "knn", "ann", "hnsw", "cosine", "cosine similarity", "vector quantization", "rank fusion", "reciprocal rank fusion", "rrf", "rag", "hybrid search"],
    signatures: ["vectorIndex", "vectorRank", "fuseRanks", "unitVector", "cosineSimilarity"],
    note: "The entry /vector of plain-text moves here first, in a format with the model id, and plain-text keeps a deprecated re-export for one MINOR. The top-k heap comes from @mark1russell7/collections, the recall and speed runs from rigor-bench, the embeddings from @procedures/llm. BM25 stays in plain-text.",
  },
  {
    area: "guidebook",
    title: "Guidebooks of cited knowledge",
    covers: "a core of cited units (a quote, a summary or a fact), each with its source, its license and a source gate; add-ons for plans (steps keyed by a case and a phase), for topics (a graph of prerequisites) and for a library (the catalog of offline bundles: each bundle a cited source with its size, license, version and checksum; a model bundle is a local language model with its quantization, its memory need and its measured tokens per second, and the fit query gives the models that run on each device of a household)",
    packages: ["@mark1russell7/guidebook", "@mark1russell7/guidebook-library"],
    repo: "mark1russell7/guidebook",
    state: "published",
    words: ["guidebook", "guide", "handbook", "manual", "knowledge base", "citation", "cited", "source license", "how-to", "plan library", "steps", "prerequisites", "curriculum", "offline library", "offline bundle", "zim", "kiwix", "model bundle", "gguf", "quantization", "fit query"],
    note: "The core names no topic. The graph of prerequisites uses @mark1russell7/collections. A quote comes only from a public-domain or licensed source, with its citation. Text helpers come from plain-text, the printed form from browser runs.",
  },
  {
    area: "language-models",
    title: "Local language models",
    covers: "a language model as procedures (a completion with tools, a stream of the answer, a structured answer) through the Anthropic Messages API; a local model as a baseUrl of the same procedures, because llama-server serves /v1/messages; the parser of llama-bench JSON into tokens per second (parseLlamaBench, from 0.68.18); embeddings (planned: an embed procedure of its own on the OpenAI-shape embeddings endpoint of llama-server, sent in batches; each result names the model, the count of numbers and the role, query or document, because many models want a different prefix for each; a long text is split first by plain-text, entry /passage). The vector index of the embeddings is in the area vectors. The model bundle record and the fit query are in guidebook (the package guidebook-library), the bandwidth probe in rigor-bench (entry /bandwidth), the search of cited units in plain-text (entry /bm25). An offline answer cites its units",
    packages: ["@procedures/llm"],
    repo: "mark1russell7/client",
    state: "published",
    words: ["llm", "language model", "local model", "local llm", "offline model", "completion", "anthropic", "messages api", "llama", "llama.cpp", "llama-server", "llama-bench", "tokens per second", "inference", "prompt", "structured output"],
  },
  {
    area: "language-kernel",
    title: "Declarative languages",
    covers: "documents in envelopes, evaluators found by a ladder, parsers, incremental schedulers; document versions and proposals, generic over the change algebra of a document type (entry /versions, planned): version documents, the replay at a version, proposals with one decision for each change, the decide that applies the kept changes, the conflict rule and the checks, with no I/O. Boards, page documents and the proposal records of a site use this one core: do not grow a second one. Queries over tables as documents (entry /query): the query/1 document, its checks and its reference evaluator. The store of tables that runs them is the area tables.",
    packages: ["@mark1russell7/coeval"],
    repo: "mark1russell7/coeval",
    state: "published",
    words: ["parser", "evaluator", "dsl", "language", "ast", "scheduler", "incremental", "document versions", "version documents", "proposals", "change algebra", "replay at a version", "query/1", "query document", "query evaluator"],
  },
  {
    area: "workflows",
    title: "Workflows as documents",
    covers: "a workflow as a document of coeval: triggers, jobs, steps that call procedures, the data between them, conditions, matrices and references to secrets (workflow); its runner: the order of the jobs, a grant check at each effect, a record of each run and a resume that replays its record (workflow-runner); the GitHub Actions add-on: the YAML of GitHub to documents and back (workflow-github); a cron of stored programs: schedules as procedures and a scheduler that a host starts, with an injectable clock and no overlapping runs (@procedures/schedule)",
    packages: ["@mark1russell7/workflow", "@mark1russell7/workflow-runner", "@mark1russell7/workflow-github", "@procedures/schedule"],
    repo: "mark1russell7/coeval",
    state: "published",
    words: ["workflow", "workflows", "workflow document", "workflow runner", "workflow step", "trigger", "triggers", "cron", "scheduled run", "github actions", "run record", "resume a run"],
    note: "@procedures/schedule is in mark1russell7/client. The clock and the schedule model (open windows, holidays) come from algebra (entry /clock). The shared CI workflows of a repository stay in the area repo-structure. The grant check of each effect uses the area access. Work on shared resources (shares, quotas, leases) goes to the scheduler.",
  },
  {
    area: "formulas",
    title: "Formulas over records",
    covers: "typed spreadsheet formulas evaluated at each record, tree node or grid cell; domains for vectors, colors, angles and numbers",
    packages: ["@mark1russell7/vex", "@mark1russell7/vex-domains", "@mark1russell7/vex-compiler"],
    repo: "mark1russell7/vex",
    state: "published",
    words: ["formula", "spreadsheet", "roll-up", "aggregate", "per record", "grid"],
    members: (
      [
        ["mixColor", "Color.mix"],
        ["relativeLuminance", "Color.relativeLuminance"],
        ["contrastRatio", "Color.contrast"],
        ["readableOn", "Color.readableOn"],
      ] as const
    ).map(([name, use]) => ({ name, use, package: "@mark1russell7/vex-domains", failsFrom: "2027-01-19" })),
  },
  {
    area: "reactive-ui",
    title: "Reactive expressions and rendering by type",
    covers:
      "the reactive node store and expressions of render, its viewer; splay renders any data with a viewer for each type; the context pool: the action ring of a node (the actions of each type as a tree of data, one ring for each level with a back circle, the open path, the parent chain, the geometry of the ring, its styles watch, bar and standard), with no framework in its core",
    packages: ["@mark1russell7/render-dsl", "@mark1russell7/render-node", "@mark1russell7/splay"],
    repo: "mark1russell7/render",
    state: "published",
    words: ["reactive", "signal", "subscription", "viewer", "render", "react", "context pool", "action ring", "radial menu", "context menu"],
    note: "@mark1russell7/splay is in mark1russell7/splay. The context pool is planned as the package @mark1russell7/render-context-pool in mark1russell7/render. The catalog of components is planned as the entry /catalog of splay: the component record (its layer, its order, the shapes that it accepts, the fit words with weights, a JSON Schema of its props, a module address), with list, describe, rank and validate as plain functions. The kit parts and the reply formats of a site are its first records: do not grow a second registry of components. The page document is planned as the package @mark1russell7/render-page in mark1russell7/render: blocks, a layout, bindings, actions as commands of the context pool (read procedures and set only in page/1), its typed changes and its validation (its versions and proposals use the entry /versions of coeval), and the browser runtime that mounts catalog components.",
  },
  {
    area: "browser-monitoring",
    title: "Observability and context",
    covers: "OpenTelemetry for browsers and Node services, and the one context of logs, metrics and traces: trace and baggage in process and across calls (otel-ts, its /context and /node entries); metric readings on demand: a pull reader with no timer and no export, and each series of a collection as a reading with its time and value (entry /pull of otel-ts); meter combinators on the API types: a fan-out to two meters, a forwarding meter and a meter that does nothing (entry /meters of @mark1russell7/lag); main-thread lag, long tasks, Web Vitals, the page lifecycle, async context in browsers; the receiving side: an always-on OTLP sink that stores logs, metrics and traces in SQLite with retention rules as data and answers by query (@mark1russell7/otel-sink, on npm since 0.1.4, in the otel-ts repository: its store is @mark1russell7/sqlite, its runner @mark1russell7/service); the views of the sink in a browser: traces with a waterfall, logs, metrics and profiles on the Grafana UI packages with no Grafana server, mounted by one call mount(element, { query }) (@mark1russell7/otel-sink-ui, on npm since 0.1.0, in the otel-ts repository)",
    note: "The full Grafana stack stays for CI, the lag tests and the dashboards. Telemetry is not copied into the event log: a saved query of the sink with a threshold gives an event (@procedures/sink), and an event carries its trace.",
    packages: ["@mark1russell7/otel-ts", "@mark1russell7/otel-sink", "@mark1russell7/otel-sink-ui", "async-browser-context", "@mark1russell7/lag", "@mark1russell7/lag-hud", "page-lifecycle-tracker"],
    repo: "mark1russell7/otel-ts",
    state: "published",
    words: ["telemetry", "web vitals", "inp", "long task", "visibility", "opentelemetry", "async context", "observability", "baggage", "traceparent", "tracing", "span", "asynclocalstorage", "context manager", "metric reader", "pull reader", "metric readings", "collect metrics", "meter", "fan-out meter", "meter fan-out", "tee meter", "forwarding meter", "meter combinator", "otlp sink", "otlp receiver", "span store", "trace store", "telemetry retention"],
    signatures: ["runInIncomingSpan", "inRequestSpan", "inIncomingSpan", "withIncomingSpan", "runInRemoteTrace", "outgoingTraceparent", "parseTraceparent", "formatTraceparent"],
  },
  {
    area: "repo-structure",
    title: "Repository structure, CI and conventions",
    covers: "new repositories and packages, the CUE presets, shared CI workflows, the API report, import boundaries, the conventions check, the release and status pages, the browser check of a built site (site-pages check), the offline shell of a built site (entry /offline of site-pages: manifest, service worker, the offline check), the React kit of a docs site (entry /react of site-pages: the theme, the content registry, the sidebar, callouts, tabs, the page footer, react.css), the build tools of a docs site (the root entry of site-pages: static routes, prerender in a browser, head tags, JSON-LD, Open Graph images, the sitemap, robots.txt, font preload)",
    packages: ["@mark1russell7/conventions", "@mark1russell7/template-cli", "@mark1russell7/cue", "@mark1russell7/api-report", "@mark1russell7/boundaries", "@mark1russell7/site-pages"],
    repo: "mark1russell7/template",
    state: "published",
    words: ["template", "ci", "workflow", "tsconfig", "package.json", "lint", "site", "pages", "render", "screenshot", "built", "offline", "manifest", "pwa", "service worker", "docs site", "react kit", "content registry", "mdx", "sidebar", "callout", "table of contents", "theme toggle", "prerender", "sitemap", "robots.txt", "open graph", "head tags", "json-ld", "font preload", "static routes", "base path"],
  },
  {
    area: "prose",
    title: "Prose rules",
    covers: "the ASD-STE100 writing rules for Markdown and doc comments",
    packages: ["@mark1russell7/ste-lint"],
    repo: "mark1russell7/ste-lint",
    state: "published",
    words: ["docs", "readme", "writing", "ste"],
  },
  {
    area: "machine-resources",
    title: "Memory and jobs on one computer",
    covers: "leases of memory and processors for jobs, queues of heavy jobs, alerts",
    packages: [],
    repo: "mark1russell7/headroom",
    state: "unpublished",
    words: ["memory", "lease", "job", "queue", "load"],
  },
  {
    area: "local-database",
    title: "Databases on one computer",
    covers: "SQLite through node:sqlite: WAL, synchronous and busy-timeout settings, migrations by user_version or by a version for each part of a file, BEGIN IMMEDIATE transactions, read transactions on one snapshot, typed append-only event logs as grow-only sets, the prune of a log by type and time with a low-water time and a record of each prune (a prune does not lower the head, and a log gives no position two times) and the redaction of one event that keeps its id (planned), the fault kind and the action of each SQLite error, recovery of a broken or stuck file (integrity check, quarantine, salvage of a log, snapshot), the filter of the experimental warning",
    packages: ["@mark1russell7/sqlite"],
    repo: "mark1russell7/sqlite",
    state: "published",
    words: ["sqlite", "database", "event log", "migration", "wal", "user_version", "append-only", "transaction", "node:sqlite", "grow-only", "integrity check", "quarantine", "corrupt", "snapshot", "backup", "read transaction", "query_only", "log prune", "prune of a log", "low-water time"],
    signatures: ["openEventLog", "salvageEventLog", "sqliteFault", "openOrQuarantine", "quietSqliteWarning"],
    modules: ["node:sqlite"],
  },
  {
    area: "releases",
    title: "Release order of the packages",
    covers: "the npm release and update plan in dependency order, provenance checks",
    packages: [],
    repo: "mark1russell7/release-train",
    state: "unpublished",
    words: ["release", "version", "semver", "provenance", "update"],
  },
  {
    area: "duplication",
    title: "The duplication atlas",
    covers: "function shapes, clone classes, shared names and packages by purpose over all public repositories, and the static analysis of code for bugs, also in the repositories of others",
    packages: [],
    repo: "metrograph-labs/codeatlas",
    state: "unpublished",
    words: ["duplicate", "clone", "copy", "static analysis", "analyzer"],
  },
  {
    area: "web-crawling",
    title: "Web crawling and API clients",
    covers: "polite fetches with robots.txt and one request per site, a store of fetched pages, the host schedule and the action for each outcome (succeed, park until, stop for, count a failure), polite calls of documented APIs (each method, a body, no page store), OAuth 2.0 client-credentials tokens (one grant in flight, a margin before the end, a drop after a 401)",
    packages: ["polite-crawler", "polite-crawler-mcp"],
    repo: "mark1russell7/crawler",
    state: "published",
    words: ["crawl", "scrape", "robots", "fetch page", "api client", "http client", "oauth", "client credentials", "access token", "rate limit", "retry after", "host schedule"],
    note: "Each package that calls the servers of others uses polite-crawler. The entry polite-crawler/api has the calls of documented APIs and the token store.",
  },
  {
    area: "alerts",
    title: "Alerts from many sources",
    covers: "one event format based on CAP (the Common Alerting Protocol), a source adapter for each feed (describe, fetch, map, check), the merge of duplicate reports into one incident (idempotent and order-free), priority as a calculation, routes over channels with acknowledgement and escalation, the health and coverage of each source, the fault suite of the pipeline",
    packages: ["@mark1russell7/alerts"],
    repo: "metrograph-labs/alerts",
    state: "published",
    words: ["alert", "alerts", "warning", "emergency", "cap", "common alerting protocol", "incident", "escalate", "escalation", "acknowledge", "severity", "urgency", "weather alert", "coverage", "heartbeat"],
    note: "The core is @mark1russell7/alerts. One package for each source and each channel is planned. It knows no person and no place: the places and keys of a user are input data. Sending goes through @procedures/notify, fetches through polite-crawler, geography through @mark1russell7/geo, the service loop through @mark1russell7/service, fault tests through rigor-chaos and rigor-proxy. An alert can be an event type of the event log, and its format stays CAP.",
  },
  {
    area: "network-labs",
    title: "Network labs and fault injection",
    covers: "labs of real software on false networks: Docker topologies of clients, routers and proxies as data, faults at layers 3 and 4 in the network namespace of a container (iptables rules and tc netem from a sidecar with NET_ADMIN, the toxics of Toxiproxy), replicated groups, kind clusters with faults in the namespaces of pods, observations on one monotonic clock; planned tiers: routed fabrics in containerlab, VMs with a kernel for each node, k3s",
    packages: ["@mark1russell7/harness", "@mark1russell7/kind"],
    repo: "mark1russell7/systems",
    state: "published",
    words: ["network lab", "toxiproxy", "toxic", "netem", "tc qdisc", "iptables", "net_admin", "sidecar", "dead peer", "black hole", "latency injection", "docker compose", "testcontainers", "kind cluster", "k3s", "k3d", "containerlab", "vrnetlab", "frr", "bgp", "bfd", "qemu"],
    note: "The labs need Docker, so they run in CI. Fault plans are data in rigor-chaos: the harness applies them at layers 3 and 4, and rigor-proxy applies them to TCP, WebSocket and HTTP streams. A repository that tests a client against a faulty network uses these labs: do not grow a local compose file with a Toxiproxy or an iptables sidecar. The containerlab, VM and k3s tiers, and with them a simulated homelab, are planned in the roadmap of mark1russell7/systems.",
  },
  {
    area: "network-names",
    title: "Network names and addresses",
    covers: "host names and domain names: the canonical form (lower case, no final dot, no brackets), the label rules of RFC 1123, IDN to punycode and back, special-use names (RFC 6761: .onion, .local, .localhost, .test), the registrable domain from the Public Suffix List (an add-on dataset with its license), the host of a URL or a bare text (no scheme, path or www.); IPv4 and IPv6 addresses, their canonical forms and classes, CIDR sets: plain functions with no fetch and no DNS lookup",
    packages: [],
    repo: "mark1russell7/net-address",
    alsoIn: ["mark1russell7/netdiag", "metrograph-labs/alerts"],
    pending: ["@mark1russell7/net-address"],
    state: "planned",
    words: ["domain name", "domain names", "hostname", "host name", "fqdn", "punycode", "idn", "idna", "public suffix", "registrable domain", "etld", "onion", "special-use name", "ip address", "ipv4", "ipv6", "cidr", "subnet", "address class", "canonical host"],
    signatures: ["canonicalHost", "parseCidr", "cidrContains", "registrableDomain", "domainOf", "isDomain"],
    note: "The address module and the target parse of netdiag move to it first, then domainOf of the alerts source-ransomware and isDomain of source-statuspage. DNS probes stay in netdiag, fetches in polite-crawler.",
  },
  {
    area: "network-diagnosis",
    title: "Network diagnosis",
    covers: "the cause of a network fault at each layer (link, Wi-Fi, IP and routes, DNS, TCP, TLS, HTTP, the path through providers) and the next step: probes as adapters that give typed facts, a catalog of faults as data, the probability of each cause from the facts, the next probe by its expected information gain, the estimators of jitter, loss, delay variation, retransmission time-out and bandwidth",
    packages: ["@mark1russell7/netdiag"],
    repo: "mark1russell7/netdiag",
    state: "published",
    words: ["network diagnosis", "diagnose", "troubleshoot", "connectivity", "reachability", "unreachable", "ping", "traceroute", "mtr", "dns lookup", "nslookup", "dig", "jitter", "packet loss", "rtt", "mtu", "tls handshake", "wifi", "wi-fi", "iperf", "netdiag"],
    note: "Commands go through @procedures/shell, statistics through rigor-statistics, timers and backoff through @mark1russell7/algebra, scheduled checks through @mark1russell7/service. Its ground truth comes from the network labs: a lab injects each fault class, and a gate holds the hit rate of each class. It checks only the networks that its user owns or names.",
  },
  {
    area: "ontology",
    title: "Ontologies and claims",
    covers:
      "a grammar of kinds and relations, a registry, claims under conditions, the codegen of SQLite, DuckDB and JSON Schema from the kinds, a drift test between the kinds and each store, and a general spine (entity, kind, relation, classification, claim, facet, quantity). The core names no topic: each topic is an add-on with its kinds. The kinds of canon are an add-on. Amounts with units come from quantity, civil time from algebra. The schema of the data of an event type can come from a kind, through the JSON Schema codegen.",
    packages: ["@mark1russell7/ontology"],
    repo: "metrograph-labs/ontology",
    state: "published",
    words: ["ontology", "knowledge graph", "taxonomy", "kinds of entities", "relation kind", "facet", "claim", "claims under conditions", "evidence", "verdict", "entity", "edge", "classification", "instance-of", "subclass-of", "version range", "drift test", "json schema", "duckdb view", "codegen"],
    signatures: ["generateDuckDbDdl", "generateSqliteDdl", "keyedRelationId", "spineRegistry", "composeRegistryInput", "rangeMeets"],
  },
];

/** A file of more homes, for example the private repositories, in the shape `{ "homes": Home[] }`. */
export function readOverlay(file: string): readonly Home[] {
  const data = JSON.parse(readFileSync(file, "utf8")) as { homes?: unknown };
  if (!Array.isArray(data.homes)) throw new Error(`${file}: the field "homes" must be an array`);
  for (const home of data.homes as Home[]) {
    if (typeof home.area !== "string" || typeof home.title !== "string" || typeof home.repo !== "string") throw new Error(`${file}: each home needs area, title and repo`);
    if (home.alsoIn !== undefined && !(Array.isArray(home.alsoIn) && home.alsoIn.every((repo) => typeof repo === "string"))) throw new Error(`${file}: alsoIn of ${home.area} must be an array of owner/name strings`);
    if (home.pending !== undefined && !(Array.isArray(home.pending) && home.pending.every((name) => typeof name === "string"))) throw new Error(`${file}: pending of ${home.area} must be an array of package names`);
    if (home.modules !== undefined && !(Array.isArray(home.modules) && home.modules.every((name) => typeof name === "string"))) throw new Error(`${file}: modules of ${home.area} must be an array of module specifiers`);
  }
  return data.homes as Home[];
}

/** This function merges the homes. A home of `extra` with the area of a home of `base` takes its place. */
export function mergeHomes(base: readonly Home[], extra: readonly Home[]): readonly Home[] {
  const areas = new Set(extra.map((home) => home.area));
  return [...base.filter((home) => !areas.has(home.area)), ...extra];
}

/** This function gives the homes that match each word of `query`, best match first. */
export function findHomes(query: string, homes: readonly Home[] = HOMES): readonly Home[] {
  const terms = query.toLowerCase().split(/\s+/).filter((term) => term.length > 0);
  if (terms.length === 0) return homes;
  const score = (home: Home): number => {
    const strong = [home.area, home.title, ...home.packages, ...home.words].join(" ").toLowerCase();
    const weak = `${home.covers} ${home.note ?? ""}`.toLowerCase();
    return terms.reduce((sum, term) => sum + (strong.includes(term) ? 2 : weak.includes(term) ? 1 : 0), 0);
  };
  return homes
    .map((home, index) => ({ home, index, score: score(home) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((row) => row.home);
}

/** What npm says of one package name: on npm or not, or no read, with the error of the read. */
export type NpmPresence = { readonly onNpm: boolean } | { readonly error: string };

/**
 * The kind of a difference between the map and npm:
 * - `missing`: a package of a published home is not on npm, and the home does not name it in `pending`.
 * - `stale-pending`: a name in `pending` is on npm. Remove it from `pending`. When it is the last planned name of a
 *   planned home, the home is published: move the names to `packages`.
 * - `stale-state`: a package of an unpublished home is on npm. The state of the home is published.
 * - `no-read`: npm gave no answer for a name. A no read is not a pass.
 * - `unnamed`: a planned home names no planned package, so nothing can be read for it.
 */
export type NpmDriftKind = "missing" | "stale-pending" | "stale-state" | "no-read" | "unnamed";

/** One difference between the map and npm. `name` is the package, absent for the kind `unnamed`. */
export interface NpmDrift {
  readonly area: string;
  readonly kind: NpmDriftKind;
  readonly name?: string;
  readonly text: string;
}

/** This function gives each package name of the homes that npm must answer for: the packages and the pending names. */
export function npmNames(homes: readonly Home[] = HOMES): readonly string[] {
  return [...new Set(homes.flatMap((home) => [...home.packages, ...(home.pending ?? [])]))];
}

/**
 * This function gives the package names that the map of homes gives as on npm. These are the packages of each
 * published home, except the names of its field `pending`.
 */
export function npmPackagesOf(homes: readonly Home[] = HOMES): ReadonlySet<string> {
  const names = new Set<string>();
  for (const home of homes) {
    if (home.state !== "published") continue;
    const pending = new Set(home.pending ?? []);
    for (const name of home.packages) if (!pending.has(name)) names.add(name);
  }
  return names;
}

/**
 * This function compares the map with the answers of npm (`facts`, by package name). A name with no answer is a no read.
 * It gives each difference, in the order of the homes. An empty list means that each name of the map agrees with npm.
 */
export function npmDrift(homes: readonly Home[], facts: ReadonlyMap<string, NpmPresence>): readonly NpmDrift[] {
  const found: NpmDrift[] = [];
  for (const home of homes) {
    const pending = new Set(home.pending ?? []);
    if (home.state === "planned" && pending.size === 0) {
      found.push({ area: home.area, kind: "unnamed", text: `${home.area}: the planned home names no package in pending, so npm cannot be read for it` });
    }
    for (const name of [...home.packages, ...[...pending].filter((name) => !home.packages.includes(name))]) {
      const fact = facts.get(name);
      if (fact === undefined || "error" in fact) {
        found.push({ area: home.area, kind: "no-read", name, text: `${home.area}: no read of ${name} on npm (${fact === undefined ? "no answer" : fact.error})` });
      } else if (pending.has(name)) {
        if (fact.onNpm) found.push({ area: home.area, kind: "stale-pending", name, text: `${home.area}: ${name} is on npm, so it leaves pending${home.state === "planned" ? " and the home moves toward published" : ""}` });
      } else if (home.state === "published" && !fact.onNpm) {
        found.push({ area: home.area, kind: "missing", name, text: `${home.area}: ${name} is not on npm, and pending does not name it` });
      } else if (home.state === "unpublished" && fact.onNpm) {
        found.push({ area: home.area, kind: "stale-state", name, text: `${home.area}: ${name} is on npm, so the state of the home is published` });
      }
    }
  }
  return found;
}

const STATE_TEXT: Record<HomeState, string> = { published: "", unpublished: " (not on npm)", planned: " (planned)", none: " (no home)" };

/** This function gives the packages of a home, each with " (not on npm)" when the home names it in `pending`. */
function packageList(home: Home, quote: (name: string) => string): string {
  const pending = new Set(home.state === "published" ? (home.pending ?? []) : []);
  return home.packages.map((name) => `${quote(name)}${pending.has(name) ? " (not on npm)" : ""}`).join(", ");
}

/** This function writes the map as a Markdown table, with the rule first. */
export function mapMarkdown(homes: readonly Home[] = HOMES): string {
  const cell = (text: string): string => text.replaceAll("|", "\\|");
  const rows = homes.map((home) => {
    const where = home.packages.length > 0 ? packageList(home, (name) => `\`${name}\``) : `\`${home.repo}\``;
    const covers = home.note === undefined ? home.covers : `${home.covers}. ${home.note}`;
    return `| ${cell(home.title)} | ${where}${STATE_TEXT[home.state]} | ${cell(covers)} |`;
  });
  return [MAP_RULE, "", "| Area | Home | Covers |", "| --- | --- | --- |", ...rows, ""].join("\n");
}

/** This function writes the homes as plain text for a terminal. */
export function mapText(homes: readonly Home[]): string {
  if (homes.length === 0) return "No area matches. Ask the maintainer for a home before you write the code.\n";
  return homes
    .map((home) => {
      const where = home.packages.length > 0 ? packageList(home, (name) => name) : home.repo;
      const lines = [`${home.title} (${home.area}): ${where}${STATE_TEXT[home.state]}`, `  covers: ${home.covers}`, `  repo: ${home.repo}`];
      if (home.alsoIn !== undefined && home.alsoIn.length > 0) lines.push(`  also in, while it moves: ${home.alsoIn.join(", ")}`);
      if (home.note !== undefined) lines.push(`  note: ${home.note}`);
      return lines.join("\n");
    })
    .join("\n\n")
    .concat("\n");
}
