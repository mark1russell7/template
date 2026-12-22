// Tests of the fetch reader of the GitHub REST API (rest.ts), and of its variant with a retry (restReader of
// scripts/lib/gh.ts). A fake fetch gives the answers, and a fake clock ends each wait at once.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { Clock } from "@mark1russell7/service";
import { githubToken, restReader } from "../lib/gh.ts";
import { type Fetch, type FetchInit, found, githubCall, messageOf, PER_PAGE, readPages } from "./rest.ts";
import { readSite } from "./site-compare.ts";

/** A fake fetch that gives each answer in turn, or throws it, and keeps the requests. */
function fakeFetch(answers: readonly ({ status: number; text: string } | Error)[]): { fetcher: Fetch; requests: { url: string; init: FetchInit }[] } {
  const requests: { url: string; init: FetchInit }[] = [];
  const fetcher: Fetch = async (url, init) => {
    const answer = answers[Math.min(requests.length, answers.length - 1)];
    requests.push({ url, init });
    if (answer === undefined || answer instanceof Error) throw answer ?? new Error("no answer");
    return { status: answer.status, text: async () => answer.text };
  };
  return { fetcher, requests };
}

const json = (status: number, body: unknown): { status: number; text: string } => ({ status, text: JSON.stringify(body) });

/** A clock that records each wait and ends it at once. */
function clock(): Clock & { waits: number[] } {
  const waits: number[] = [];
  return {
    waits,
    now: () => 0,
    after: (ms, run) => {
      waits.push(ms);
      queueMicrotask(run);
      return () => {};
    },
  };
}

describe("githubCall", () => {
  it("sends the token only in the header, the version of the API and a time limit", async () => {
    const { fetcher, requests } = fakeFetch([json(200, { a: 1 })]);
    assert.deepEqual(await githubCall(fetcher, "secret")("GET", "https://api.example/x"), { status: 200, body: { a: 1 }, text: '{"a":1}' });
    const [request] = requests;
    assert.deepEqual(request?.init.headers, { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", authorization: "Bearer secret" });
    assert.equal(request?.url.includes("secret"), false);
    assert.ok(request?.init.signal instanceof AbortSignal);
    assert.equal(request?.init.body, undefined);
  });

  it("sends a body as JSON with its type, and no authorization with no token", async () => {
    const { fetcher, requests } = fakeFetch([json(202, null)]);
    await githubCall(fetcher, "")("PUT", "https://api.example/x", { body: { b: 2 }, accept: "application/vnd.github.raw" });
    assert.equal(requests[0]?.init.body, '{"b":2}');
    assert.deepEqual(requests[0]?.init.headers, { accept: "application/vnd.github.raw", "x-github-api-version": "2022-11-28", "content-type": "application/json" });
  });

  it("gives null for a body that is empty or not JSON, and keeps its text", async () => {
    const { fetcher } = fakeFetch([{ status: 200, text: "" }, { status: 502, text: "<html>" }]);
    const call = githubCall(fetcher, "t");
    assert.deepEqual(await call("GET", "u"), { status: 200, body: null, text: "" });
    assert.deepEqual(await call("GET", "u"), { status: 502, body: null, text: "<html>" });
  });
});

describe("found", () => {
  it("gives no value for a 404, and throws the message of each other failure", () => {
    assert.equal(found({ status: 404, body: { message: "Not Found" } }, "x"), undefined);
    assert.deepEqual(found({ status: 204, body: null }, "x"), { status: 204, body: null });
    assert.throws(() => found({ status: 403, body: { message: "rate limit" } }, "repos/o/r"), /^Error: GET repos\/o\/r gave HTTP 403: rate limit$/u);
    assert.equal(messageOf({ status: 500, body: null }), "HTTP 500");
  });
});

describe("readPages", () => {
  const items = (body: unknown): number[] => (body as { items: number[] }).items;
  const full = Array.from({ length: PER_PAGE }, (_, index) => index);

  it("reads the pages until one is not full, and keeps the query of the path", async () => {
    const paths: string[] = [];
    const read = async (path: string): Promise<unknown> => ({ items: paths.push(path) === 1 ? full : [100] });
    assert.deepEqual(await readPages(read, "x?a=1", { items, pages: 5, tooLong: "too long" }), [...full, 100]);
    assert.deepEqual(paths, ["x?a=1&per_page=100&page=1", "x?a=1&per_page=100&page=2"]);
  });

  it("stops at total_count after a full page, and throws for a list that is too long", async () => {
    let reads = 0;
    const read = (total?: number) => async (): Promise<unknown> => (reads++, { items: full, ...(total === undefined ? {} : { total_count: total }) });
    assert.equal((await readPages(read(PER_PAGE), "x", { items, pages: 5, tooLong: "too long" })).length, PER_PAGE);
    assert.equal(reads, 1);
    await assert.rejects(readPages(read(), "x", { items, pages: 2, tooLong: "too long" }), /too long/u);
    assert.equal(reads, 3);
  });
});

describe("restReader", () => {
  const env = { GH_TOKEN: "t" };

  it("tries again after a server error and a broken connection, and gives no value for a 404", async () => {
    const broken = new TypeError("fetch failed", { cause: Object.assign(new Error("socket"), { code: "ECONNRESET" }) });
    const { fetcher, requests } = fakeFetch([json(502, null), broken, new DOMException("time limit", "TimeoutError"), json(200, { a: 1 }), json(404, {})]);
    const fake = clock();
    const read = await restReader({ fetcher, env, clock: fake });
    assert.deepEqual(await read("repos/o/r"), { a: 1 });
    assert.equal(fake.waits.length, 3);
    assert.equal(requests[0]?.url, "https://api.github.com/repos/o/r");
    assert.equal(await read("repos/o/none"), undefined);
    assert.equal(fake.waits.length, 3);
  });

  it("does not try again after an error of the request", async () => {
    const { fetcher, requests } = fakeFetch([json(422, { message: "Validation Failed" })]);
    await assert.rejects((await restReader({ fetcher, env, clock: clock() }))("x"), /HTTP 422: Validation Failed/u);
    assert.equal(requests.length, 1);
  });

  it("takes the token from GH_TOKEN, then GITHUB_TOKEN, then gh", async () => {
    const exec = async (args: readonly string[]): Promise<string> => `${args.join(" ")}\n`;
    assert.equal(await githubToken({ env: { GH_TOKEN: "a", GITHUB_TOKEN: "b" }, exec }), "a");
    assert.equal(await githubToken({ env: { GH_TOKEN: "", GITHUB_TOKEN: "b" }, exec }), "b");
    assert.equal(await githubToken({ env: {}, exec }), "auth token");
  });
});

describe("readSite of site-compare.ts", () => {
  it("reads the site config and the workflows, and takes a 404 as no value", async () => {
    const answers: Record<string, unknown> = {
      "": { default_branch: "trunk" },
      "/contents/.github/workflows?ref=trunk": [{ name: "pages.yml", type: "file" }, { name: "notes.md", type: "file" }],
      "/contents/.github/workflows/pages.yml?ref=trunk": "jobs: {}\n",
    };
    const accepts: string[] = [];
    const fetcher: Fetch = async (url, init) => {
      const answer = answers[url.replace("https://api.github.com/repos/Owner/site", "")];
      accepts.push(init.headers["accept"] ?? "");
      return { status: answer === undefined ? 404 : 200, text: async () => (typeof answer === "string" ? answer : JSON.stringify(answer ?? {})) };
    };
    assert.deepEqual(await readSite("Owner", "site", "t", fetcher), { url: "https://owner.github.io/site/", files: { config: undefined, workflows: ["jobs: {}\n"] } });
    assert.equal(accepts.filter((accept) => accept === "application/vnd.github.raw").length, 2);
    await assert.rejects(readSite("Owner", "site", "t", async () => ({ status: 500, text: async () => "" })), /GET repos\/Owner\/site gave HTTP 500/u);
  });
});

it("rest.ts imports nothing, because a job starts its users from a sparse checkout with no install", () => {
  assert.doesNotMatch(readFileSync(join(import.meta.dirname, "rest.ts"), "utf8"), /^import |\bimport\(/mu);
});

it("no other script calls the REST API with headers of its own", () => {
  // Each entry of this list starts from a checkout that does not have rest.ts. The list only gets shorter.
  const own = ["ai-review/codex-review.ts", "workflows/verified-tree.ts"];
  const scripts = join(import.meta.dirname, "..");
  const callers = readdirSync(scripts, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.includes("node_modules"))
    .filter((file) => /["']x-github-api-version["']/iu.test(readFileSync(join(scripts, file), "utf8")));
  assert.deepEqual(callers.sort(), [...own, "workflows/rest.ts"].sort());
});
