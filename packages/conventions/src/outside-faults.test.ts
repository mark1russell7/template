// The faults of a server of others, at the linked block check: a scripted server gives the replies, and a fault proxy puts
// the faults of a rigor-chaos plan into the connections. The clock of these tests moves at each wait, so no test sleeps.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Fault, faultPlanOf } from "@mark1russell7/rigor-chaos";
import { startFaultProxy, type FaultProxy } from "@mark1russell7/rigor-proxy";
import { gitFixtures } from "@mark1russell7/rigor-testkit/git-fixture";
import { type ScriptedReply, type ScriptedServer, startScriptedServer } from "@mark1russell7/rigor-testkit/http";
import { type Clock, backoffBand } from "@mark1russell7/service";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { noteRead, readReads, readsFile, staleRead, writeReads } from "./reads-record.ts";
import { blockHash, homeAnswer, sharedDocsRule, type HomeAnswer } from "./rules/shared-docs.ts";
import { type CheckOptions, runChecks, type RuleResult } from "./run.ts";
import { LOAD_BACKOFF, LOAD_TRIES, loadText, type TextAnswer } from "./text-load.ts";

const repos = gitFixtures("conventions-outside-");
const open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const one of open.splice(0)) await one.close();
});
afterAll(() => repos.remove());

const LIMIT_MS = 30_000;
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const BODY = ["A shared rule.", "", "It has two lines."];
const HOME = `# Home\n\n<!-- shared:one -->\n${BODY.join("\n")}\n<!-- /shared:one -->\n`;
const LINK = `https://raw.githubusercontent.com/o/home/${COMMIT}/docs/HOME.md`;

/** A clock that moves at once to the end of each wait. The limit of the whole time ends only by `expire`. */
function stepClock(): Clock & { readonly waits: number[]; expire(): void } {
  let now = 0;
  let limit: (() => void) | undefined;
  const waits: number[] = [];
  return {
    waits,
    now: () => now,
    after(ms, run) {
      if (ms === LIMIT_MS) {
        limit = run;
        return () => (limit = undefined);
      }
      waits.push(ms);
      const timer = setImmediate(() => {
        now += ms;
        run();
      });
      return () => clearImmediate(timer);
    },
    expire: () => limit?.(),
  };
}

interface Case {
  readonly replies: readonly ScriptedReply[];
  readonly faults?: readonly Fault[];
  /** The limit of the whole time ends when the server has this number of requests. */
  readonly expireAt?: number;
  readonly random?: () => number;
}

interface Seen {
  readonly answer: TextAnswer;
  readonly waits: readonly number[];
  readonly server: ScriptedServer;
  readonly proxy: FaultProxy;
}

/** This function downloads the home from the scripted server, through the fault proxy. */
async function load({ replies, faults = [], expireAt, random = () => 0 }: Case): Promise<Seen> {
  const server = await startScriptedServer({ routes: [{ path: "/home", replies }] });
  open.push(server);
  const proxy = await startFaultProxy({ target: { port: server.port }, plan: faultPlanOf(faults), protocol: "http" });
  open.unshift(proxy);
  const clock = stepClock();
  const pending = loadText(`http://127.0.0.1:${String(proxy.port)}/home`, { timeoutMs: LIMIT_MS }, { clock, random });
  if (expireAt !== undefined) {
    await expect.poll(() => server.requests.length, { timeout: 5000 }).toBe(expireAt);
    clock.expire();
  }
  return { answer: await pending, waits: clock.waits, server, proxy };
}

/** This function makes a repository with one linked block. */
function repository(modules = true): string {
  const root = repos.shared("linked", linkedRepository);
  if (modules) mkdirSync(join(root, "node_modules"));
  return root;
}

function linkedRepository(): string {
  const root = repos.folder();
  repos.write(root, {
    "package.json": { name: "one" },
    ".gitignore": "node_modules\n",
    "docs/RULES.md": `<!-- linked:one -->\n[docs/HOME.md](https://github.com/o/home/blob/${COMMIT}/docs/HOME.md)\n<!-- /linked:one -->\n`,
    "docs/shared.lock.json": { file: "docs/RULES.md", linked: { one: { repo: "o/home", path: "docs/HOME.md", commit: COMMIT, sha256: blockHash(BODY) } } },
  });
  repos.stageAll(root);
  return root;
}

/** This function starts the rule with one answer of the home, on one day. */
function check(root: string, answer: HomeAnswer, today = "2026-01-10", options: Partial<CheckOptions> = {}): RuleResult {
  const [result] = runChecks({ root, only: ["shared-docs"], rules: [sharedDocsRule((urls) => new Map(urls.map((url) => [url, answer])))], env: { CI: "true" }, today, ...options }).rules;
  if (result === undefined) throw new Error("no result");
  return result;
}

const down: HomeAnswer = { error: "HTTP 503", noRead: true };

describe("the linked block check at each fault", () => {
  it("503 and then 200: the new try reads the home, so the result is equal", async () => {
    const { answer, server, waits } = await load({ replies: [{ status: 503 }, { body: HOME }] });
    expect([server.requests.length, waits]).toEqual([2, [1000]]);
    expect(check(repository(), homeAnswer(answer))).toMatchObject({ status: "pass", breaks: [] });
  });

  it("503 on each try: no read, with a warning and no break", async () => {
    const { answer, server, waits } = await load({ replies: [{ status: 503 }] });
    expect(server.requests).toHaveLength(LOAD_TRIES);
    expect(waits).toEqual([1000, 2000, 4000, 8000]);
    const result = check(repository(), homeAnswer(answer));
    expect(result).toMatchObject({ status: "pass", breaks: [] });
    expect(result.noRead).toContain(`did not answer at ${LINK}: HTTP 503.`);
    expect(result.noRead).toContain("a fault of the server or of the connection, not of the change");
  });

  it("a cut in the body: a new try reads the home, and a cut in each try is no read and never a changed text", async () => {
    const head = HOME.slice(0, 40);
    const cut = (connection: number): Fault => ({ connection, direction: "down", at: { byte: 120 }, kind: "cut" });
    const once = await load({ replies: [{ body: HOME }], faults: [cut(0)] });
    expect(once.proxy.records.map((record) => record.kind)).toEqual(["cut"]);
    expect(once.answer).toEqual({ status: 200, text: HOME });
    const each = await load({ replies: [{ body: HOME }], faults: Array.from({ length: LOAD_TRIES }, (_, i) => cut(i)) });
    expect(each.answer).toEqual({ error: expect.any(String) as string, noRead: true });
    expect(JSON.stringify(each.answer)).not.toContain(head);
    expect(check(repository(), homeAnswer(each.answer))).toMatchObject({ status: "pass", noRead: expect.stringContaining("did not answer") as string });
  });

  it("a reset of the connection: a new try reads the home", async () => {
    const { answer } = await load({ replies: [{ body: HOME }], faults: [{ connection: 0, direction: "down", at: { byte: 0 }, kind: "reset" }] });
    expect(answer).toEqual({ status: 200, text: HOME });
  });

  it("a slow answer: the limit of the whole time ends the download, and the result is no read", async () => {
    const { answer, waits } = await load({ replies: [{ body: HOME }], faults: [{ connection: 0, direction: "down", at: { byte: 0 }, kind: "stall", ms: 60_000 }], expireAt: 1 });
    expect(answer).toEqual({ error: "no answer in 30 s", noRead: true });
    expect(waits).toEqual([]);
    expect(check(repository(), homeAnswer(answer)).status).toBe("pass");
  });

  it("503 and then a slow answer: the result keeps the 503, which tells more than the limit", async () => {
    const { answer } = await load({ replies: [{ status: 503 }, { body: HOME, delayMs: 60_000 }], expireAt: 2 });
    expect(answer).toMatchObject({ status: 503 });
  });

  it("a 404: a break at once, with no new try", async () => {
    const { answer, server, waits } = await load({ replies: [{ status: 404 }, { body: HOME }] });
    expect([server.requests.length, waits]).toEqual([1, []]);
    const result = check(repository(), homeAnswer(answer));
    expect(result.status).toBe("break");
    expect(result.breaks[0]?.message).toContain("HTTP 404");
    expect(result.noRead).toBeUndefined();
  });

  it("a changed text: a break at once, with no new try", async () => {
    const { answer, server } = await load({ replies: [{ body: HOME.replace("two lines", "three lines") }] });
    expect(server.requests).toHaveLength(1);
    const result = check(repository(), homeAnswer(answer));
    expect(result.status).toBe("break");
    expect(result.breaks[0]?.message).toContain("not the hash of its lock");
  });
});

describe("loadText", () => {
  it("waits in the band of the backoff, and starts no try after the limit", async () => {
    for (const random of [() => 0, () => 0.5, () => 0.999]) {
      const { waits } = await load({ replies: [{ status: 429 }], random });
      expect(waits).toHaveLength(LOAD_TRIES - 1);
      waits.forEach((wait, index) => {
        const band = backoffBand(LOAD_BACKOFF, index + 1);
        expect(wait).toBeGreaterThanOrEqual(band.low);
        expect(wait).toBeLessThanOrEqual(band.high);
      });
    }
    let calls = 0;
    const clock = stepClock();
    const late: Clock = { now: () => clock.now() + calls * 10_000, after: clock.after };
    const get = (): Promise<{ status: number; text(): Promise<string> }> => {
      calls += 1;
      return Promise.resolve({ status: 500, text: () => Promise.resolve("") });
    };
    expect(await loadText("https://example.com/", { timeoutMs: LIMIT_MS }, { clock: late, random: () => 0, get })).toEqual({ status: 500, text: "" });
    // The tries end at 10 s and at 21 s. The third one ends at 33 s, after the limit
    expect(calls).toBe(3);
  });

  it("gives an error with no `noRead` for a text that is not a URL, because the fault is ours", async () => {
    expect(await loadText("not a url", { timeoutMs: LIMIT_MS })).toEqual({ error: "not a url is not a URL" });
  });
});

describe("the record of the reads", () => {
  it("a link that is down is a warning for 6 days and a break on day 7, and a good read starts the count again", () => {
    const root = repository();
    const good: HomeAnswer = { text: HOME };
    expect(check(root, good, "2026-01-01")).toMatchObject({ status: "pass" });
    expect(check(root, down, "2026-01-03").noRead).toContain("The first no read is of 2026-01-03, and the last good read is of 2026-01-01.");
    expect(check(root, down, "2026-01-09")).toMatchObject({ status: "pass" });
    const red = check(root, down, "2026-01-10");
    expect(red.status).toBe("break");
    expect(red.breaks[0]?.message).toContain("The link has no good read since 2026-01-03, 7 days or more.");
    expect(check(root, good, "2026-01-10")).toMatchObject({ status: "pass" });
    expect(check(root, down, "2026-01-11")).toMatchObject({ status: "pass" });
    expect(readReads(readsFile(root) ?? "")).toEqual({ [LINK]: { good: "2026-01-10", noReadSince: "2026-01-11" } });
  });

  it("a 404 does not count as a good read, so it does not clear the days", () => {
    const root = repository();
    check(root, down, "2026-01-01");
    expect(check(root, { error: "HTTP 404" }, "2026-01-04").status).toBe("break");
    expect(check(root, down, "2026-01-08").breaks[0]?.message).toContain("since 2026-01-01");
  });

  it("one bad answer after a quiet month is a warning", () => {
    expect(staleRead(noteRead({ good: "2026-01-01" }, false, "2026-02-01"), "2026-02-01")).toBe(false);
  });

  it("tells when it has no earlier record and when it cannot keep one, and reads no broken record", () => {
    const root = repository();
    expect(check(root, down).noRead).toContain("The check has no earlier record.");
    expect(check(root, down).noRead).not.toContain("no earlier record");
    expect(check(repository(false), down).noRead).toContain("cannot keep a record");
    const file = readsFile(root) ?? "";
    for (const text of ["{", "[]", '{"format":"other/1","reads":{}}']) {
      repos.write(root, { "node_modules/.cache/conventions/outside-reads.json": text });
      expect(readReads(file)).toBeUndefined();
    }
    repos.write(root, { "node_modules/.cache/conventions/outside-reads.json": JSON.stringify({ format: "outside-reads/1", reads: { a: { good: "2026-99-99", noReadSince: 3 }, b: 1 } }) });
    expect(readReads(file)).toEqual({ a: {}, b: {} });
    expect(writeReads(join(file, "under-a-file.json"), {})).toBe(false);
    expect(readFileSync(file, "utf8")).toContain("outside-reads/1");
  });
});
