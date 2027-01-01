// Tests of the script that tells a fault of the npm registry from a fault of the change. The registry is a scripted server,
// and a fault proxy puts the faults of a rigor-chaos plan into its connections. No test asks the npm registry.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, describe, it } from "node:test";
import { type Fault, faultPlanOf } from "@mark1russell7/rigor-chaos";
import { startFaultProxy } from "@mark1russell7/rigor-proxy";
import { type ScriptedReply, startScriptedServer } from "@mark1russell7/rigor-testkit/http";
import { type Clock, backoffBand } from "@mark1russell7/service";
import { loadText } from "../../packages/conventions/src/text-load.ts";
import { explain, judge, type Look, registryFaults, RELEASE_WINDOW_MS, RETRY, type Run, runWithReads, type Verdict } from "./npm-read.ts";

const open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const one of open.splice(0)) await one.close();
});

/** The time of the failure of 2026-12-28, from the log of its job. */
const FAILED = Date.parse("2026-12-28T19:53:08.431Z");
/** The time at which npm published the version. */
const PUBLISHED = "2026-12-28T19:53:14.448Z";
/** The lines of that log. */
const ETARGET = [
  "npm error code ETARGET",
  "npm error notarget No matching version found for @aws-sdk/types@^3.975.3.",
  "npm error notarget In most cases you or one of your dependencies are requesting a package version that doesn't exist.",
  "npm error A complete log of this run can be found in: /home/runner/.npm/_logs/2026-12-28T19_52_58_268Z-debug-0.log",
  "",
].join("\n");
const PNPM = (range: string): string => `[ERR_PNPM_NO_MATCHING_VERSION] No matching version found for b@${range}\n\nThis error happened while installing the dependencies of a@2.0.0\n`;
const COMMAND = ["npx", "--yes", "--package", "renovate@45.4.0", "--", "renovate-config-validator"];

/** A clock that ends each wait at once. It never ends a wait of `limit`, the time of one look. */
function quickClock(limit?: number): Clock & { readonly waits: number[] } {
  let now = 0;
  const waits: number[] = [];
  return {
    waits,
    now: () => now,
    after(ms, run) {
      if (ms === limit) return () => undefined;
      waits.push(ms);
      const timer = setImmediate(() => {
        now += ms;
        run();
      });
      return () => clearImmediate(timer);
    },
  };
}

/** This function gives the reply of a registry with the versions of a package and their publish times. */
const packument = (time: Readonly<Record<string, string>>): ScriptedReply => ({
  body: JSON.stringify({ versions: Object.fromEntries(Object.keys(time).map((version) => [version, {}])), time, "dist-tags": { latest: Object.keys(time).at(-1) } }),
});

/** This function starts a registry and gives the look at it. Each package has a list of replies, and the last one repeats. */
async function registry(replies: Readonly<Record<string, readonly ScriptedReply[]>>, faults: readonly Fault[] = []): Promise<Look> {
  const server = await startScriptedServer({ routes: Object.entries(replies).map(([name, list]) => ({ path: `/${name.replaceAll("/", "%2f")}`, replies: list })) });
  const proxy = await startFaultProxy({ target: { port: server.port }, plan: faultPlanOf(faults), protocol: "http" });
  open.push(proxy, server);
  return (url) => loadText(url.replace("https://registry.npmjs.org", `http://127.0.0.1:${String(proxy.port)}`), { timeoutMs: 30_000 }, { clock: quickClock(30_000), random: () => 0 });
}

/** This function judges one log at one time. */
const judged = async (log: string, look: Look, now: number): Promise<Verdict> => judge(registryFaults(log), look, () => now);

describe("the faults of a log", () => {
  it("reads the ETARGET of npm, and the version and the asking package of pnpm", () => {
    assert.deepEqual(registryFaults(ETARGET), [{ kind: "version", name: "@aws-sdk/types", range: "^3.975.3" }]);
    assert.deepEqual(registryFaults(PNPM("^2.1.0")), [{ kind: "version", name: "b", range: "^2.1.0", asker: { name: "a", version: "2.0.0" } }]);
    assert.deepEqual(registryFaults("\u001b[31m[ERR_PNPM_NO_MATCHING_VERSION]\u001b[39m No matching version found for @x/b@>=1 <2 while fetching it from https://registry.npmjs.org/\n"), [{ kind: "version", name: "@x/b", range: ">=1 <2" }]);
  });

  it("reads a 404 of a tarball as a version, a 404 of a list as a package, and a 5xx as a server fault", () => {
    assert.deepEqual(registryFaults("[ERR_PNPM_TARBALL_HTTP_STATUS] GET https://registry.npmjs.org/@x/b/-/b-1.2.3-rc.1.tgz: Not Found - 404"), [{ kind: "version", name: "@x/b", range: "1.2.3-rc.1" }]);
    assert.deepEqual(registryFaults("npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/@x%2fb - Not found"), [{ kind: "package", name: "@x/b" }]);
    assert.deepEqual(registryFaults("[ERR_PNPM_FETCH_503] GET https://registry.npmjs.org/b: Service Unavailable - 503"), [{ kind: "server", url: "https://registry.npmjs.org/b", reason: "HTTP 503" }]);
    assert.deepEqual(registryFaults("npm error code ECONNRESET\nnpm error network aborted"), [{ kind: "server", url: "https://registry.npmjs.org/-/ping", reason: "ECONNRESET" }]);
  });

  it("gives nothing for another fault, also when pnpm did a download again before it", () => {
    const again = "WARN GET https://registry.npmjs.org/b error (503). Will retry in 10 seconds.\n";
    assert.deepEqual(registryFaults(`${again}src/a.ts(1,1): error TS2322: a type\n`), []);
    assert.deepEqual(registryFaults("a test: expected 200 of https://registry.npmjs.org/b, received 503\n"), []);
    assert.deepEqual(registryFaults(`${again}[ERR_PNPM_FROZEN_LOCKFILE] the lockfile is old\n[ERR_PNPM_FETCH_404] GET https://registry.npmjs.org/b: Not Found - 404\n`), []);
    assert.deepEqual(registryFaults(`${again}[ERR_PNPM_NO_MATCHING_VERSION] No matching version found for b@9\n`), [{ kind: "version", name: "b", range: "9" }]);
  });
});

describe("the three results of a version", () => {
  it("no read: npm published the version after the failure, and the reason has the publish time", async () => {
    const look = await registry({ "@aws-sdk/types": [packument({ "3.975.2": "2026-12-20T00:00:00.000Z", "3.975.3": PUBLISHED })] });
    assert.deepEqual(await judged(ETARGET, look, FAILED + 10_000), {
      result: "no read",
      reason: `npm did not have @aws-sdk/types@^3.975.3 yet. It has 3.975.3 since ${PUBLISHED}, 4 s before this look`,
    });
  });

  it("no read: npm does not have the version, and the package that needs it is new", async () => {
    const look = await registry({ b: [packument({ "2.0.0": "2026-01-01T00:00:00.000Z" })], a: [packument({ "2.0.0": PUBLISHED })] });
    const { result, reason } = await judged(PNPM("^2.1.0"), look, Date.parse(PUBLISHED) + 60_000);
    assert.equal(result, "no read");
    assert.match(reason, /^npm does not have b@\^2\.1\.0 yet\. a@2\.0\.0, which needs it, is on npm since 2026-12-28T19:53:14\.448Z, 60 s before/);
  });

  it("failed: the window of the release is over, for the version and for the package that needs it", async () => {
    const late = Date.parse(PUBLISHED) + RELEASE_WINDOW_MS;
    const has = await registry({ "@aws-sdk/types": [packument({ "3.975.3": PUBLISHED })] });
    assert.equal((await judged(ETARGET, has, late)).result, "no read");
    const old = await judged(ETARGET, has, late + 1);
    assert.deepEqual(old, { result: "failed", reason: `npm has @aws-sdk/types@3.975.3 since ${PUBLISHED}, so a new release is not the cause` });
    const lacks = await registry({ b: [packument({ "2.0.0": "2026-01-01T00:00:00.000Z" })], a: [packument({ "2.0.0": PUBLISHED })] });
    assert.deepEqual(await judged(PNPM("^2.1.0"), lacks, late + 1), { result: "failed", reason: "npm does not have b@^2.1.0. The newest version is 2.0.0, since 2026-01-01T00:00:00.000Z" });
  });

  it("failed: a version and a package that npm does not have, with no new release that asks for them", async () => {
    const look = await registry({ b: [packument({ "2.0.0": PUBLISHED })] });
    const now = Date.parse(PUBLISHED);
    assert.equal((await judged("[ERR_PNPM_NO_MATCHING_VERSION] No matching version found for b@^9.0.0", look, now)).result, "failed");
    assert.deepEqual(await judged("npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/gone - Not found", look, now), { result: "failed", reason: "npm does not have gone" });
  });

  it("failed: one fault of the change next to one new release", async () => {
    const look = await registry({ b: [packument({ "2.0.0": PUBLISHED })] });
    const log = "[ERR_PNPM_NO_MATCHING_VERSION] No matching version found for b@2.0.0\n[ERR_PNPM_NO_MATCHING_VERSION] No matching version found for b@3.0.0\n";
    assert.deepEqual(await judged(log, look, Date.parse(PUBLISHED)), { result: "failed", reason: `npm does not have b@3.0.0. The newest version is 2.0.0, since ${PUBLISHED}` });
  });
});

describe("a fault of the registry at the look", () => {
  const now = Date.parse(PUBLISHED) + 1000;
  const good = packument({ "3.975.3": PUBLISHED });

  it("503 and then 200, a cut in the body and then 200: the look reads the list", async () => {
    const busy = await registry({ "@aws-sdk/types": [{ status: 503 }, good] });
    assert.match((await judged(ETARGET, busy, now)).reason, /It has 3\.975\.3 since/);
    const cut = await registry({ "@aws-sdk/types": [good] }, [{ connection: 0, direction: "down", at: { byte: 100 }, kind: "cut" }]);
    assert.match((await judged(ETARGET, cut, now)).reason, /It has 3\.975\.3 since/);
  });

  it("503 always, a cut always and a text that is not a list: no read", async () => {
    const down = await registry({ "@aws-sdk/types": [{ status: 503 }] });
    assert.deepEqual(await judged(ETARGET, down, now), { result: "no read", reason: "the registry gave HTTP 503 for the list of the versions of @aws-sdk/types" });
    const cut = await registry({ "@aws-sdk/types": [good] }, Array.from({ length: 5 }, (_, connection): Fault => ({ connection, direction: "down", at: { byte: 100 }, kind: "cut" })));
    assert.equal((await judged(ETARGET, cut, now)).result, "no read");
    const page = await registry({ "@aws-sdk/types": [{ body: "<html>" }] });
    assert.equal((await judged(ETARGET, page, now)).result, "no read");
  });

  it("a 5xx of the command is a no read only when the look sees it too", async () => {
    const log = "[ERR_PNPM_FETCH_503] GET https://registry.npmjs.org/b: Service Unavailable - 503";
    assert.equal((await judged(log, await registry({ b: [{ status: 502 }] }), now)).result, "no read");
    assert.equal((await judged(log, await registry({ b: [good] }), now)).result, "failed");
  });
});

/** This function starts the command with a list of its results. The last result repeats. */
async function starts(runs: readonly Run[], look: Look, now: number, random = () => 0): Promise<{ code: number; envs: object[]; lines: string[]; waits: number[] }> {
  const envs: object[] = [];
  const lines: string[] = [];
  const clock = quickClock();
  const start = (_: readonly string[], env: Readonly<Record<string, string>>): Promise<Run> => Promise.resolve(runs[Math.min(envs.push(env), runs.length) - 1] as Run);
  const code = await runWithReads(COMMAND, { start, look, say: (line) => void lines.push(line), now: () => now, clock, random });
  return { code, envs, lines, waits: clock.waits };
}

describe("run", () => {
  const types = { "@aws-sdk/types": [packument({ "3.975.3": PUBLISHED })] };

  it("starts the command again after the ETARGET of 2026-12-28, with no cached list, and passes", async () => {
    const { code, envs, lines } = await starts([{ code: 1, log: ETARGET }, { code: 0, log: "" }], await registry(types), FAILED + 10_000);
    assert.equal(code, 0);
    assert.deepEqual(envs, [{}, { npm_config_prefer_online: "true" }]);
    assert.deepEqual(lines, [`::warning title=npm::Try 1 of 6: npm did not have @aws-sdk/types@^3.975.3 yet. It has 3.975.3 since ${PUBLISHED}, 4 s before this look. The command starts again.`]);
  });

  it("gives a warning and passes when each try has a no read, with waits in the band of the backoff", async () => {
    for (const random of [() => 0, () => 0.999]) {
      const { code, envs, lines, waits } = await starts([{ code: 1, log: ETARGET }], await registry(types), FAILED + 10_000, random);
      assert.deepEqual([code, envs.length, lines.length], [0, RETRY.tries, RETRY.tries]);
      assert.match(lines.at(-1) ?? "", /^::warning title=npm::No read: npm did not have .* a fault of the registry, not of the change\.$/);
      waits.forEach((wait, index) => {
        const { low, high } = backoffBand(RETRY, index + 1);
        assert.ok(wait >= low && wait <= high, `${String(wait)} is not in ${String(low)}..${String(high)}`);
      });
    }
  });

  it("fails with the code of the command: at once for a version that the command names, after the tries for another one", async () => {
    const look = await registry({ renovate: [packument({ "45.3.0": "2026-01-01T00:00:00.000Z" })], "@aws-sdk/types": [packument({ "3.0.0": "2026-01-01T00:00:00.000Z" })] });
    const named = await starts([{ code: 7, log: "npm error code ETARGET\nnpm error notarget No matching version found for renovate@45.4.0.\n" }], look, FAILED);
    assert.deepEqual([named.code, named.envs.length], [7, 1]);
    assert.deepEqual(named.lines, ["::error title=npm::npm does not have renovate@45.4.0. The newest version is 45.3.0, since 2026-01-01T00:00:00.000Z."]);
    const other = await starts([{ code: 1, log: ETARGET }], look, FAILED);
    assert.deepEqual([other.code, other.envs.length], [1, RETRY.tries]);
  });

  it("gives the code of another failure at once, with no line of its own", async () => {
    const { code, envs, lines } = await starts([{ code: 3, log: "ERROR: a preset is not valid\n" }], () => Promise.reject(new Error("no look")), FAILED);
    assert.deepEqual([code, envs.length, lines], [3, 1, []]);
  });
});

describe("explain, and the command line", () => {
  const temp = mkdtempSync(join(tmpdir(), "npm-read-"));
  after(() => rmSync(temp, { recursive: true, force: true }));
  const script = join(import.meta.dirname, "npm-read.ts");
  const command = (...args: string[]): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

  it("gives 0 for a no read, and 1 for a version that npm does not have and for another failure", async () => {
    const lines: string[] = [];
    const say = (line: string): void => void lines.push(line);
    const look = await registry({ "@aws-sdk/types": [packument({ "3.975.3": PUBLISHED })] });
    assert.equal(await explain(ETARGET, { look, say, now: () => FAILED + 10_000 }), 0);
    assert.equal(await explain(ETARGET, { look, say, now: () => FAILED + 86_400_000 }), 1);
    assert.equal(await explain("a test failed\n", { look, say }), 1);
    assert.deepEqual(lines.map((line) => line.slice(0, 20)), ["::warning title=npm:", "::error title=npm::n"]);
  });

  it("starts a command with no shell, shows its output and gives its code", () => {
    const passes = command("run", "--", process.execPath, "-e", "console.log(process.argv[1]); console.error('two')", "$HOME; one");
    assert.deepEqual([passes.status, passes.stdout, passes.stderr], [0, "$HOME; one\n", "two\n"]);
    assert.equal(command("run", "--", process.execPath, "-e", "process.exit(4)").status, 4);
    const log = join(temp, "add.log");
    writeFileSync(log, "a type error\n");
    assert.equal(command("explain", log).status, 1);
    assert.equal(command("run").status, 2);
  });
});
