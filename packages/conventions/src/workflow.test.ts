// The parser reader parseWorkflow: triggers, permissions, secrets, jobs, steps and faults. A last test reads the
// workflows of the template with both readers, so a field of the line reader can move to the parser one at a time.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MATRIX_EXPAND_MAX, parseAction, parseWorkflow, readAction, readWorkflow, type ParsedWorkflow } from "./index.ts";

const lines = (...text: string[]): string => `${text.join("\n")}\n`;

/** This function reads a text that must parse, and fails the test on a fault. */
function parsed(text: string): ParsedWorkflow {
  const workflow = parseWorkflow("demo.yml", text);
  expect(workflow.faults).toEqual([]);
  return workflow;
}

describe("parseWorkflow", () => {
  it("reads the filters of each event that has one, in each form of a list", () => {
    const filters = parsed(
      lines(
        "on:",
        "  pull_request:",
        "    paths:",
        "      - packages/rig/**",
        "      - \"!packages/rig/docs/**\"",
        "    branches: main",
        "  push:",
        "    branches: [main]",
        "    paths-ignore: [docs/**]",
        "  workflow_dispatch:",
        "  schedule:",
        "    - cron: \"4 6 * * 1\"",
        "jobs: {}",
      ),
    ).filters;
    expect(filters).toEqual({
      pull_request: { paths: ["packages/rig/**", "!packages/rig/docs/**"], branches: ["main"] },
      push: { branches: ["main"], "paths-ignore": ["docs/**"] },
    });
    expect(parsed(lines("on: [push, pull_request]", "jobs: {}")).filters).toEqual({});
    expect(parsed(lines("on:", "  pull_request:", "    types: [opened]", "jobs: {}")).filters).toEqual({});
  });

  it("reads the triggers in each form of on, also on as a quoted key", () => {
    expect(parsed(lines("on: push", "jobs: {}")).triggers).toEqual(["push"]);
    expect(parsed(lines("on: [pull_request_target, workflow_run]", "jobs: {}")).triggers).toEqual(["pull_request_target", "workflow_run"]);
    expect(parsed(lines('"on":', "  workflow_run:", "    workflows: [CI]", "  pull_request:", "jobs: {}")).triggers).toEqual(["workflow_run", "pull_request"]);
    expect(parsed(lines("on:", "  - push", "  - workflow_dispatch", "jobs: {}")).triggers).toEqual(["push", "workflow_dispatch"]);
    expect(parsed(lines("on: { pull_request_target: { types: [opened] } }", "jobs: {}")).triggers).toEqual(["pull_request_target"]);
  });

  it("reads the permissions of the workflow and of each job", () => {
    const workflow = parsed(
      lines(
        "on: push",
        "permissions: {}",
        "jobs:",
        "  none:",
        "    runs-on: ubuntu-latest",
        "  read:",
        "    permissions: read-all",
        "  scopes:",
        "    permissions:",
        "      contents: read",
        "      pull-requests: write",
        "  empty:",
        "    permissions:",
      ),
    );
    expect(workflow.permissions).toEqual({});
    expect(workflow.jobs.map((job) => [job.id, job.permissions])).toEqual([
      ["none", null],
      ["read", "read-all"],
      ["scopes", { contents: "read", "pull-requests": "write" }],
      ["empty", "null"],
    ]);
    expect(parsed(lines("on: push", "jobs: {}")).permissions).toBeNull();
  });

  it("reads the inputs of a called workflow and of a step, and the script of a step", () => {
    const workflow = parsed(
      lines(
        "on: push",
        "jobs:",
        "  ci:",
        "    uses: o/r/.github/workflows/ci.yml@v1",
        "    with:",
        "      scripts: typecheck test",
        "      retries: 2",
        "  steps:",
        "    runs-on: ubuntu-latest",
        "    steps:",
        "      - uses: actions/setup-node@v6",
        "        with:",
        "          node-version: 26",
        "      - run: |",
        "          pnpm install",
        "          pnpm check:conventions",
      ),
    );
    const [ci, steps] = workflow.jobs;
    expect(ci?.with).toEqual({ scripts: "typecheck test", retries: "2" });
    expect(steps?.with).toEqual({});
    expect(steps?.steps.map((step) => [step.with, step.run])).toEqual([
      [{ "node-version": "26" }, ""],
      [{}, "pnpm install\npnpm check:conventions"],
    ]);
  });

  it("reads the inputs of workflow_call with their type, default and required, and the id and env of a step", () => {
    const workflow = parsed(
      lines(
        "on:",
        "  push:",
        "  workflow_call:",
        "    inputs:",
        "      deploy:",
        "        type: boolean",
        "        default: true",
        "      env:",
        "        description: The variables as JSON",
        "        type: string",
        '        default: "{}"',
        "      retries:",
        "        type: number",
        "        default: 2",
        "      base:",
        "        required: true",
        "jobs:",
        "  build:",
        "    runs-on: ubuntu-latest",
        "    steps:",
        "      - id: config",
        "        env:",
        "          ALLOW_SKIP: a b",
        "          NEEDS: ${{ toJSON(needs) }}",
        "        run: echo",
      ),
    );
    expect(workflow.inputs).toEqual({
      deploy: { type: "boolean", description: "", required: false, default: true },
      env: { type: "string", description: "The variables as JSON", required: false, default: "{}" },
      retries: { type: "number", description: "", required: false, default: 2 },
      base: { type: "string", description: "", required: true, default: null },
    });
    expect(Object.keys(workflow.inputs)).toEqual(["deploy", "env", "retries", "base"]);
    const [step] = workflow.jobs[0]?.steps ?? [];
    expect([step?.id, step?.env]).toEqual(["config", { ALLOW_SKIP: "a b", NEEDS: "${{ toJSON(needs) }}" }]);
    expect(parsed(lines("on: workflow_dispatch", "jobs: {}")).inputs).toEqual({});
  });

  it("gives the line of each step, and the default folder of each job, else of the workflow", () => {
    const workflow = parsed(
      lines(
        "on: push",
        "defaults:",
        "  run:",
        "    working-directory: site",
        "jobs:",
        "  own:",
        "    defaults:",
        "      run:",
        "        shell: bash",
        "        working-directory: ${{ inputs.working-directory }}",
        "    steps:",
        "      - uses: actions/checkout@v6",
        "      # a comment",
        "      - name: Test",
        "        run: pnpm test",
        "  top:",
        "    defaults:",
        "      run:",
        "        shell: bash",
        "    steps:",
        "      - run: pnpm build",
      ),
    );
    const [own, top] = workflow.jobs;
    expect(own?.steps.map((step) => step.line)).toEqual([12, 14]);
    expect(own?.defaultDirectory).toBe("${{ inputs.working-directory }}");
    expect(top?.steps.map((step) => step.line)).toEqual([21]);
    expect(top?.defaultDirectory).toBe("site");
    expect(parsed(lines("on: push", "jobs:", "  a:", "    steps: []")).jobs[0]?.defaultDirectory).toBe("");
  });

  it("finds each reference to a secret in an expression, and no word secrets outside one", () => {
    const workflow = parsed(
      lines(
        "on: push",
        "env:",
        "  TOP: ${{ secrets.TOP_TOKEN }}",
        "jobs:",
        "  build:",
        "    if: secrets.IN_IF != ''",
        "    env:",
        "      A: ${{ Secrets.Mixed_Case }}",
        "      B: ${{ secrets['IN_BRACKETS'] }}",
        "      C: ${{ toJSON(secrets) }}",
        "    steps:",
        "      - run: echo the secrets of the job are not in this text",
        "      - name: Deploy",
        "        with:",
        "          token: ${{ github.token }} and ${{ secrets.DEPLOY }}",
        "          secrets.KEY: a key is not an expression",
        "  call:",
        "    uses: octo/shared/.github/workflows/build.yml@v1",
        "    secrets: inherit",
        "  calm:",
        "    steps:",
        "      - run: echo ${{ github.event.inputs.secrets }} ${{ needs.a.outputs.secrets }}",
      ),
    );
    const [build, call, calm] = workflow.jobs;
    // The variables of the workflow and of each job, with the expression as it is
    expect(workflow.env).toEqual({ TOP: "${{ secrets.TOP_TOKEN }}" });
    expect(workflow.jobs.map((job) => Object.keys(job.env ?? {}))).toEqual([["A", "B", "C"], [], []]);
    expect(build?.env?.["B"]).toBe("${{ secrets['IN_BRACKETS'] }}");
    expect(build?.secrets).toEqual(["IN_IF", "Mixed_Case", "IN_BRACKETS", "*", "DEPLOY"]);
    expect(build?.steps.map((step) => step.secrets)).toEqual([[], ["DEPLOY"]]);
    expect(call).toMatchObject({ uses: "octo/shared/.github/workflows/build.yml", secrets: ["inherit"], steps: [] });
    expect(calm?.secrets).toEqual([]);
    expect(workflow.secrets).toEqual(["TOP_TOKEN", "IN_IF", "Mixed_Case", "IN_BRACKETS", "*", "DEPLOY", "inherit"]);
  });

  it("counts a reference in an expression with no end, and in each place of an alias one time", () => {
    const workflow = parsed(
      lines(
        "on: push",
        "jobs:",
        "  a:",
        "    env: &shared",
        "      KEY: ${{ secrets.SHARED }}",
        "    steps:",
        "      - run: echo ${{ secrets.OPEN",
        "        env: *shared",
      ),
    );
    expect(workflow.jobs[0]?.secrets).toEqual(["SHARED", "OPEN"]);
    expect(workflow.jobs[0]?.steps[0]?.secrets).toEqual(["OPEN", "SHARED"]);
  });

  it("reads the jobs and the steps with the labels of the line reader", () => {
    const workflow = parsed(
      lines(
        "name: Demo",
        "on: workflow_dispatch",
        "jobs:",
        "  a:",
        "    steps:",
        "      - uses: actions/checkout@0123456789abcdef0123456789abcdef01234567 # v6",
        "        with: { persist-credentials: false }",
        "      - { name: Flow, uses: actions/setup-node@v6, if: always() }",
        "      - run: |",
        "          echo one",
        "          echo two",
        "      - id: last",
        "        shell: bash",
        "  b:",
        "    needs: a",
        "    if: >-",
        "      github.event_name ==",
        "      'workflow_dispatch'",
        "    steps: []",
      ),
    );
    expect(workflow.name).toBe("Demo");
    expect(workflow.jobs.map((job) => [job.id, job.needs, job.if])).toEqual([
      ["a", [], ""],
      ["b", ["a"], "github.event_name == 'workflow_dispatch'"],
    ]);
    expect(workflow.jobs[0]?.steps.map((step) => [step.label, step.if, step.uses])).toEqual([
      ["actions/checkout", "", "actions/checkout"],
      ["Flow", "always()", "actions/setup-node"],
      ["echo one", "", ""],
      ["last", "", ""],
    ]);
    expect(parsed(lines("on: push", "jobs: {}")).name).toBe("demo.yml");
  });

  it("reads the name and the max-parallel of each job, and gives null for no limit or an expression", () => {
    const workflow = parsed(
      lines(
        "on: push",
        "jobs:",
        "  cells:",
        "    name: Harness",
        "    strategy:",
        "      max-parallel: 2",
        "      matrix: { cell: [1, 2, 3] }",
        "    steps: []",
        "  wide:",
        "    strategy: { matrix: { os: [a, b] } }",
        "    steps: []",
        "  given:",
        "    strategy:",
        "      max-parallel: ${{ inputs.width }}",
        "    steps: []",
        "  zero:",
        "    strategy: { max-parallel: 0 }",
        "    steps: []",
        "  whole:",
        "    strategy: ${{ fromJSON(inputs.strategy) }}",
        "    steps: []",
      ),
    );
    // An expression gives an unknown limit, and no limit gives no expression.
    expect(workflow.jobs.map((job) => [job.id, job.name, job.maxParallel, job.maxParallelExpression])).toEqual([
      ["cells", "Harness", 2, false],
      ["wide", "wide", null, false],
      ["given", "given", null, true],
      ["zero", "zero", null, false],
      ["whole", "whole", null, true],
    ]);
  });

  it("counts the jobs of each matrix as GitHub expands it, with exclude and include", () => {
    const job = (...strategy: string[]): string[] => ["    strategy:", ...strategy.map((line) => "      " + line), "    steps: []"];
    const big = `[${Array.from({ length: 41 }, (_, i) => i).join(", ")}]`;
    const workflow = parsed(
      lines(
        "on: push",
        "jobs:",
        "  plain:",
        "    steps: []",
        "  limit:",
        ...job("max-parallel: 2"),
        "  grid:",
        ...job("matrix: { os: [a, b], node: [20, 22] }"),
        "  excluded:",
        ...job("matrix:", "  os: [a, b]", "  node: [20, 22]", "  exclude: [{ os: a, node: 20 }]"),
        "  partial:",
        ...job("matrix:", "  os: [a, b]", "  node: [20, 22]", "  exclude: [{ os: a }]"),
        "  extended:",
        ...job("matrix:", "  os: [a, b]", "  node: [20, 22]", "  include: [{ os: a, extra: x }]"),
        "  added:",
        ...job("matrix:", "  os: [a, b]", "  node: [20, 22]", "  include: [{ os: c }]"),
        // The example of the GitHub docs ("Expanding or adding matrix configurations") gives 6 jobs
        "  docs:",
        ...job(
          "matrix:",
          "  fruit: [apple, pear]",
          "  animal: [cat, dog]",
          "  include:",
          "    - color: green",
          "    - { color: pink, animal: cat }",
          "    - { fruit: apple, shape: circle }",
          "    - fruit: banana",
          "    - { fruit: banana, animal: cat }",
        ),
        "  only:",
        ...job("matrix: { include: [{ a: 1 }, { a: 2 }, { a: 3 }] }"),
        "  objects:",
        ...job("matrix:", "  cfg: [{ os: a, v: 1 }, { os: b, v: 2 }]", "  exclude: [{ cfg: { v: 1, os: a } }]"),
        "  empty:",
        ...job("matrix: { os: [] }"),
        "  planned:",
        ...job("matrix: ${{ fromJSON(needs.plan.outputs.matrix) }}"),
        "  given:",
        ...job("matrix:", "  cell: ${{ fromJSON(inputs.cells) }}"),
        "  givenInclude:",
        ...job("matrix:", "  os: [a]", "  include: ${{ fromJSON(inputs.extra) }}"),
        "  huge:",
        ...job(`matrix: { a: ${big}, b: ${big}, c: ${big} }`),
      ),
    );
    expect(workflow.faults).toEqual([]);
    expect(Object.fromEntries(workflow.jobs.map((j) => [j.id, j.matrixJobs]))).toEqual({
      plain: 1,
      limit: 1,
      grid: 4,
      excluded: 3,
      partial: 2,
      extended: 4,
      added: 5,
      docs: 6,
      only: 3,
      objects: 1,
      empty: 0,
      planned: null,
      given: null,
      givenInclude: null,
      huge: null,
    });
    expect(41 ** 3).toBeGreaterThan(MATRIX_EXPAND_MAX);
  });

  it("reads the runner of each job, as one label, a list, a map or an expression", () => {
    const workflow = parsed(
      lines(
        "on: push",
        "jobs:",
        "  one: { runs-on: ubuntu-latest }",
        "  list:",
        "    runs-on:",
        "      - self-hosted",
        "      - \" linux \"",
        "  group: { runs-on: { group: large } }",
        "  both: { runs-on: { group: large, labels: [linux, x64] } }",
        "  label: { runs-on: { labels: linux } }",
        "  matrix:",
        "    runs-on: ${{ matrix.os }}",
        "  mixed: { runs-on: [self-hosted, \"${{ inputs.size }}\"] }",
        "  empty: { runs-on: }",
        "  call: { uses: ./.github/workflows/x.yml }",
      ),
    );
    expect(workflow.faults).toEqual([]);
    expect(Object.fromEntries(workflow.jobs.map((j) => [j.id, j.runsOn]))).toEqual({
      one: { labels: ["ubuntu-latest"], group: "" },
      list: { labels: ["self-hosted", "linux"], group: "" },
      group: { labels: [], group: "large" },
      both: { labels: ["linux", "x64"], group: "large" },
      label: { labels: ["linux"], group: "" },
      matrix: { labels: ["${{ matrix.os }}"], group: "" },
      mixed: { labels: ["self-hosted", "${{ inputs.size }}"], group: "" },
      empty: null,
      call: null,
    });
    expect(workflow.jobs.find((j) => j.id === "list")?.lines["runs-on"]).toBe(5);
  });

  it("reads the concurrency of the file and of each job, as one text or as a map", () => {
    const workflow = parsed(
      lines(
        "on: push",
        "concurrency: ci-${{ github.ref }}",
        "jobs:",
        "  none:",
        "    steps: []",
        "  map:",
        "    concurrency:",
        "      group: deploy",
        "      cancel-in-progress: true",
        "  given:",
        "    concurrency:",
        "      group: ${{ github.workflow }}-${{ github.sha }}",
        "      cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
        "  bare:",
        "    concurrency: { group: pages }",
      ),
    );
    expect(workflow.concurrency).toEqual({ group: "ci-${{ github.ref }}", cancelInProgress: false });
    expect(workflow.jobs.map((j) => [j.id, j.concurrency])).toEqual([
      ["none", null],
      ["map", { group: "deploy", cancelInProgress: true }],
      ["given", { group: "${{ github.workflow }}-${{ github.sha }}", cancelInProgress: "${{ github.event_name == 'pull_request' }}" }],
      ["bare", { group: "pages", cancelInProgress: false }],
    ]);
    expect(parsed(lines("on: push", "jobs: {}")).concurrency).toBeNull();
  });

  it("gives faults and no job for a file that does not parse, two documents or YAML 1.1", () => {
    const broken = parseWorkflow("demo.yml", lines("on: push", "jobs:", "  a:", "    steps:", "      - run: |", "echo at column one", "  b: {"));
    expect(broken.faults.length).toBeGreaterThan(0);
    expect(broken).toMatchObject({ triggers: [], jobs: [], secrets: [], permissions: null });

    const twice = parseWorkflow("demo.yml", lines("on: push", "permissions: {}", "permissions: write-all", "jobs: {}"));
    expect(twice.faults.map((fault) => fault.line)).toEqual([3]);
    expect(twice.permissions).toBeNull();

    const two = parseWorkflow("demo.yml", lines("on: push", "jobs: {}", "---", "on: pull_request_target", "jobs: {}"));
    expect(two.faults).toEqual([{ line: 3, column: 1, message: "The file has 2 YAML documents, and a workflow is one document" }]);
    expect(two.triggers).toEqual([]);

    // YAML 1.1 reads the key on as true, so the reader would see no trigger
    const old = parseWorkflow("demo.yml", lines("%YAML 1.1", "---", "on: pull_request_target", "jobs: {}"));
    expect(old.faults).toEqual([{ line: 1, column: 1, message: "The file asks for YAML 1.1, and the reader takes only YAML 1.2" }]);
    expect(old.triggers).toEqual([]);
  });

  it("gives no fact and no fault for an empty file or a file that is not a map", () => {
    expect(parseWorkflow("demo.yml", "")).toEqual({ file: "demo.yml", name: "demo.yml", triggers: [], inputs: {}, dispatchInputs: {}, filters: {}, permissions: null, env: {}, concurrency: null, secrets: [], jobs: [], faults: [], lines: {} });
    expect(parseWorkflow("demo.yml", "- push\n")).toMatchObject({ triggers: [], jobs: [], faults: [] });
  });

  it("gives a fault, and does not throw, for too many aliases", () => {
    const text = lines("on: push", "a: &a [x, x, x, x, x, x, x, x, x, x]", "b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a, *a]", "c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b, *b]", "jobs: {}");
    const workflow = parseWorkflow("demo.yml", text);
    expect(workflow.faults).toHaveLength(1);
    expect(workflow.jobs).toEqual([]);
  });
});

describe("the two readers on the workflows of the template", () => {
  const folder = join(import.meta.dirname, "../../../.github/workflows");
  const files = readdirSync(folder).filter((file) => /\.ya?ml$/.test(file)).sort();

  it("finds the workflows of the template", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it.each(files)("%s: the jobs, the needs, the conditions and the steps are the same", (file) => {
    const text = readFileSync(join(folder, file), "utf8");
    const parser = parseWorkflow(file, text);
    expect(parser.faults).toEqual([]);
    const line = readWorkflow(file, text);
    // The line reader gives a job that calls a workflow one step `calls <workflow>`
    const asLines = parser.jobs.map((job) => ({
      id: job.id,
      if: job.if,
      needs: job.needs,
      steps: job.steps.length === 0 && job.uses !== "" ? [{ label: `calls ${job.uses}`, if: "", uses: job.uses }] : job.steps.map(({ label, if: condition, uses }) => ({ label, if: condition, uses })),
    }));
    expect(asLines).toEqual(line.jobs);
    expect(parser.name).toBe(line.name);
  });
});

describe("parseAction", () => {
  it("reads the inputs and the steps of a composite action, with the line of each step", () => {
    const action = parseAction(
      "demo/action.yml",
      lines(
        "name: Demo",
        "description: A demo action",
        "inputs:",
        "  token:",
        "    description: The token",
        "    required: true",
        "  retries:",
        '    default: "3"',
        "runs:",
        "  using: composite",
        "  steps:",
        "    # A comment is no step",
        "    - id: parents",
        "      shell: bash",
        "      env:",
        "        TOKEN: ${{ inputs.token }}",
        "      run: |",
        "        git log -1",
        "        echo done",
        "    - uses: actions/checkout@v7",
        "      with:",
        "        path: .x",
      ),
    );
    expect(action.faults).toEqual([]);
    expect([action.name, action.description, action.using]).toEqual(["Demo", "A demo action", "composite"]);
    expect(action.inputs).toEqual({
      token: { type: "string", description: "The token", required: true, default: null },
      retries: { type: "string", description: "", required: false, default: "3" },
    });
    expect(action.steps.map((step) => [step.line, step.label, step.id, step.run, step.uses, step.with, step.env, step.secrets])).toEqual([
      [13, "git log -1", "parents", "git log -1\necho done", "", {}, { TOKEN: "${{ inputs.token }}" }, []],
      [20, "actions/checkout", "", "", "actions/checkout", { path: ".x" }, {}, []],
    ]);
  });

  it("gives no steps for an action that is not composite, and faults for a file that does not parse", () => {
    const node = parseAction("a.yml", lines("name: Node", "runs:", "  using: node24", "  main: index.js"));
    expect([node.using, node.steps, node.faults]).toEqual(["node24", [], []]);
    const broken = parseAction("a.yml", lines("name: [", "runs: {}"));
    expect(broken.faults.length).toBeGreaterThan(0);
    expect([broken.name, broken.steps]).toEqual(["a.yml", []]);
    expect(parseAction("a.yml", lines("a: 1", "---", "b: 2")).faults.map((fault) => fault.message)).toEqual(["The file has 2 YAML documents, and an action is one document"]);
    expect(parseAction("a.yml", "")).toEqual({ file: "a.yml", name: "a.yml", description: "", using: "", inputs: {}, steps: [], faults: [] });
  });

  const folder = join(import.meta.dirname, "../../../.github/actions");
  const actions = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && readdirSync(join(folder, entry.name)).includes("action.yml"))
    .map((entry) => entry.name)
    .sort();

  it("finds the actions of the template", () => {
    expect(actions.length).toBeGreaterThan(5);
  });

  it.each(actions)("%s: the steps and the inputs are the same as the line reader gives", (name) => {
    const text = readFileSync(join(folder, name, "action.yml"), "utf8");
    const parser = parseAction(name, text);
    expect(parser.faults).toEqual([]);
    const line = readAction(name, text);
    expect(parser.steps.map(({ label, if: condition, uses }) => ({ label, if: condition, uses }))).toEqual(line.jobs[0]?.steps ?? []);
    expect(Object.keys(parser.inputs)).toEqual(line.inputs.map((input) => input.name));
    expect(parser.name).toBe(line.name);
  });
});
