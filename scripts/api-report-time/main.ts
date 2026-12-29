// The time of two versions of api-report on one package of a repository. Each run is a fresh process, and the order of
// the arms turns each round. The script changes the report of the package during the runs, and it puts it back.
//
//   node scripts/api-report-time/main.ts --old <cli.js> --new <cli.js> --root <repository> --package packages/client --base <commit> [--rounds 15] [--out times.json]
//
// The repository has its packages installed, and the package is built. The report has the form 1 at the start.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createPrinter } from "@mark1russell7/text/print";

const { values } = parseArgs({
  options: {
    old: { type: "string", default: "" },
    new: { type: "string", default: "" },
    root: { type: "string", default: "." },
    package: { type: "string", default: "packages/client" },
    base: { type: "string", default: "HEAD~1" },
    rounds: { type: "string", default: "15" },
    out: { type: "string", default: "times.json" },
  },
});
const root = resolve(values.root);
const file = join(root, values.package, "test/api/public-api.txt");
const [oldCli, newCli] = [resolve(values.old), resolve(values.new)];

/** This function starts one command of a version, and gives its time and its exit code. */
function start(cli: string, args: readonly string[]): { readonly ms: number; readonly code: number | null; readonly output: string } {
  const from = performance.now();
  const { status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args, values.package], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, GITHUB_STEP_SUMMARY: "" } });
  return { ms: performance.now() - from, code: status, output: stdout + stderr };
}

const first = readFileSync(file, "utf8");
const semver = ["semver", "--base", values.base];
try {
  const update = start(newCli, ["update"]);
  const second = readFileSync(file, "utf8");
  if (update.code !== 0 || !second.includes("\n## Names: form 2\n")) throw new Error(`The command update did not write the form 2: ${update.output}`);
  const arms = [
    { name: "check, old version", cli: oldCli, args: ["check"], report: first },
    { name: "check, new version, form 1", cli: newCli, args: ["check"], report: first },
    { name: "check, new version, form 2", cli: newCli, args: ["check"], report: second },
    { name: "semver, old version", cli: oldCli, args: semver, report: first },
    { name: "semver, old version again", cli: oldCli, args: semver, report: first },
    { name: "semver, new version, form 1", cli: newCli, args: semver, report: first },
    { name: "semver, new version, form 2", cli: newCli, args: semver, report: second },
    { name: "semver --self, new version, form 2", cli: newCli, args: ["semver", "--self"], report: second },
  ].map((arm) => ({ ...arm, times: [] as number[], codes: new Set<number | null>(), output: "" }));
  for (let round = 0; round < Number(values.rounds); round++) {
    const turn = round % arms.length;
    const order = [...arms.slice(turn), ...arms.slice(0, turn)];
    for (const arm of round % 2 === 0 ? order : order.toReversed()) {
      writeFileSync(file, arm.report);
      const { ms, code, output } = start(arm.cli, arm.args);
      arm.times.push(ms);
      arm.codes.add(code);
      arm.output = output;
    }
  }
  const rows = arms.map(({ name, times, codes }) => {
    const sorted = times.toSorted((a, b) => a - b);
    const [low, middle, high] = [0, Math.floor(sorted.length / 2), sorted.length - 1].map((index) => Math.round(sorted[index] ?? 0));
    return `| ${name} | ${low} | ${middle} | ${high} | ${[...codes].join(", ")} |`;
  });
  const table = [`${values.package}, base ${values.base}, ${values.rounds} rounds, ${cpus()[0]?.model ?? "unknown CPU"}`, "", "| Arm | Lowest ms | Middle ms | Highest ms | Exit codes |", "|---|---|---|---|---|", ...rows, ""].join("\n");
  createPrinter({ out: process.stdout, err: process.stderr }).line(table);
  if (process.env["GITHUB_STEP_SUMMARY"]) appendFileSync(process.env["GITHUB_STEP_SUMMARY"], table);
  const records = arms.map(({ name, times, codes, output }) => ({ name, times, codes: [...codes], output }));
  writeFileSync(values.out, `${JSON.stringify({ package: values.package, base: values.base, node: process.version, cpu: cpus()[0]?.model, characters: { form1: first.length, form2: second.length }, records }, null, 2)}\n`);
} finally {
  writeFileSync(file, first);
}
