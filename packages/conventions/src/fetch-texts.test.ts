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
     require("node:http").createServer((request, response) => {
       if (request.url === "/slow") return;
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
    expect(answers.get(`${origin}/slow`)).toEqual({ error: expect.stringMatching(/time/i) as string });
    expect(answers.get(`${origin}/one`)).toMatchObject({ status: 200 });
    expect(answers.get("not a url")).toHaveProperty("error");
  });

  it("gives an empty map for no URL", () => {
    expect(fetchTexts([], { timeoutMs: 1 }).size).toBe(0);
  });
});
