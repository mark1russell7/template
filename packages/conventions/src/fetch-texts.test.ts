// The downloads of the rules run in a thread, and the check waits for them. The server of these tests runs in a thread of
// its own, because the wait stops the event loop of the test.
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { countProcessStarts } from "@mark1russell7/rigor-testkit/process-starts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchTexts } from "./fetch-texts.ts";

const counts = countProcessStarts();
let server: Worker;
let origin = "";

beforeAll(async () => {
  server = new Worker(
    `const { parentPort } = require("node:worker_threads");
     const seen = new Map();
     require("node:http").createServer((request, response) => {
       if (request.url === "/slow") return;
       const count = (seen.get(request.url) ?? 0) + 1;
       seen.set(request.url, count);
       if (request.url === "/count") return void response.end(JSON.stringify([...seen]));
       if (request.url === "/busy-once" && count === 1) response.statusCode = 503;
       if (request.url === "/busy") response.statusCode = 503;
       if (request.url === "/cut-once" && count === 1) return void request.socket.destroy();
       if (request.url === "/none") response.statusCode = 404;
       response.end(request.url + " " + (request.headers["accept"] ?? ""));
     }).listen(0, "127.0.0.1", function () { parentPort.postMessage(this.address().port); });`,
    { eval: true },
  );
  const [port] = (await once(server, "message")) as [number];
  origin = `http://127.0.0.1:${String(port)}`;
});
afterAll(() => server.terminate());

describe("fetchTexts", () => {
  it("gives the status and the text of each URL, with the headers, and starts no process", () => {
    counts.clear();
    const answers = fetchTexts([`${origin}/one`, `${origin}/none`], { timeoutMs: 5000, headers: { accept: "text/x" } });
    expect([...answers]).toEqual([
      [`${origin}/one`, { status: 200, text: "/one text/x" }],
      [`${origin}/none`, { status: 404, text: "/none text/x" }],
    ]);
    expect([...counts]).toEqual([]);
  });

  it("gives the error of a download that has no answer in its time, and keeps the other answers", () => {
    const answers = fetchTexts([`${origin}/slow`, `${origin}/one`, "not a url"], { timeoutMs: 300 });
    expect(answers.get(`${origin}/slow`)).toEqual({ error: "no answer in 0.3 s", noRead: true });
    expect(answers.get(`${origin}/one`)).toMatchObject({ status: 200 });
    // The fault is ours, so the error has no `noRead`
    expect(answers.get("not a url")).toEqual({ error: "not a url is not a URL" });
  });

  it("tries again after a fault of the server or a cut, and not after an answer that a new try cannot change", () => {
    const answers = fetchTexts([`${origin}/busy-once`, `${origin}/cut-once`], { timeoutMs: 5000 });
    expect(answers.get(`${origin}/busy-once`)).toMatchObject({ status: 200 });
    expect(answers.get(`${origin}/cut-once`)).toMatchObject({ status: 200 });
    fetchTexts([`${origin}/none`], { timeoutMs: 5000 });
    const counted = fetchTexts([`${origin}/count`], { timeoutMs: 5000 }).get(`${origin}/count`) as { readonly text: string };
    const tries = new Map(JSON.parse(counted.text) as [string, number][]);
    // The first test asked for /none one time, and this test asked one time
    expect([tries.get("/busy-once"), tries.get("/cut-once"), tries.get("/none")]).toEqual([2, 2, 2]);
  });

  it("gives the fault when each try has it, and starts no try after the time limit", () => {
    // The first wait is 0.5 s to 1 s, and the second one is 1 s to 2 s, so the third try is always after the limit
    const start = performance.now();
    expect(fetchTexts([`${origin}/busy`], { timeoutMs: 1400 }).get(`${origin}/busy`)).toMatchObject({ status: 503 });
    // Five tries wait 7.5 s or more. A slow machine has no time for the second try, and outside-faults.test.ts has the exact
    // count on a fake clock.
    expect(performance.now() - start).toBeLessThan(5000);
    const counted = fetchTexts([`${origin}/count`], { timeoutMs: 5000 }).get(`${origin}/count`) as { readonly text: string };
    expect(new Map(JSON.parse(counted.text) as [string, number][]).get("/busy")).toBeLessThanOrEqual(2);
  });

  it("gives an empty map for no URL", () => {
    expect(fetchTexts([], { timeoutMs: 1 }).size).toBe(0);
  });
});
