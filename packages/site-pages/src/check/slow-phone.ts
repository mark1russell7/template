/**
 * The slow phone pass of the `check` command. It opens the first page of the check in a phone with a slow network and CPU.
 * It measures two times:
 *
 * - The first paint: from the start of the page to its first text or picture (`first-contentful-paint`).
 * - The time from a press on a link to the first paint of the next page.
 *
 * The network, the CPU and the screen are the mobile values of Lighthouse. Each request takes 150 ms more. The network
 * gives 1.6 Mbit/s down, and the CPU is 4 times slower. Each round starts a new browser, so its cache is empty.
 *
 * The pass is a measure, not a gate: it does not fail the check. A time limit needs many times from one
 * kind of computer, and the shared runners have more than one CPU model.
 *
 * The pass throttles the page. The requests of a service worker have no throttle.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { launch, type Page } from "./browser.ts";
import { serve } from "./serve.ts";

/** The screen, the network and the CPU of the phone. They are the mobile values of Lighthouse. */
export const SLOW_PHONE = {
  width: 412,
  height: 823,
  scale: 1.75,
  /** The latency of each request, in milliseconds. */
  latencyMs: 150,
  /** The speeds of the network, in bytes per second: 1.6 Mbit/s down and 750 kbit/s up. */
  down: 200_000,
  up: 93_750,
  /** The CPU is slower by this factor. */
  cpu: 4,
} as const;

/** The largest count of rounds. */
export const SLOW_PHONE_MAX_ROUNDS = 25;

/** The settings of the slow phone pass. */
export interface SlowPhoneOptions {
  /** The count of rounds: an odd whole number, so one round is the middle one. */
  rounds: number;
  /** The names of performance marks of the page (`performance.mark`), for example the first frame of a 3D picture. */
  marks: readonly string[];
}

/** The times of one round, in milliseconds. A time that the round did not see is absent. */
export interface SlowPhoneRound {
  /** The time from the start of the page to its first text or picture. */
  firstPaintMs?: number | undefined;
  /** The time from the start of the page to each mark of the settings. */
  marks: Record<string, number>;
  /** The time from the press on the link to the first paint of the next page. */
  pressMs?: number | undefined;
  /** The path of the next page. */
  next?: string | undefined;
  /** The reason why a time is absent. */
  problems: string[];
}

/** The result of the slow phone pass. */
export interface SlowPhoneResult {
  page: string;
  rounds: SlowPhoneRound[];
  /** The middle value of each time over the rounds that have it. */
  middle: { firstPaintMs?: number | undefined; pressMs?: number | undefined; marks: Record<string, number> };
}

/** This function checks the settings of the pass. `where` names their source in the message. */
export function slowPhoneOptions(value: unknown, where: string): SlowPhoneOptions | Error {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return new Error(`${where} must be an object with the field rounds, not ${JSON.stringify(value)}`);
  const { rounds, marks = [], ...others } = value as Record<string, unknown>;
  const unknown = Object.keys(others);
  if (unknown.length > 0) return new Error(`${where} has the field ${JSON.stringify(unknown[0])}: the fields are rounds and marks`);
  if (typeof rounds !== "number" || !Number.isInteger(rounds) || rounds < 1 || rounds > SLOW_PHONE_MAX_ROUNDS || rounds % 2 === 0) return new Error(`${where}: rounds must be an odd whole number from 1 to ${SLOW_PHONE_MAX_ROUNDS}, not ${JSON.stringify(rounds)}`);
  if (!Array.isArray(marks) || !marks.every((mark): mark is string => typeof mark === "string" && mark !== "")) return new Error(`${where}: marks must be a list of names of performance marks`);
  return { rounds, marks };
}

/**
 * This function reads the settings of the pass from the field `sitePages.slowPhone` of the `package.json` in `cwd`.
 *
 * @returns the settings, undefined when the file or the field is missing, or an Error that tells the problem
 */
export function readSlowPhone(cwd: string): SlowPhoneOptions | undefined | Error {
  let manifest: { sitePages?: { slowPhone?: unknown } } | null;
  try {
    manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as typeof manifest;
  } catch {
    return undefined;
  }
  const value = manifest?.sitePages?.slowPhone;
  return value === undefined ? undefined : slowPhoneOptions(value, "the field sitePages.slowPhone of package.json");
}

/** This function gives the middle value of a list, or undefined for an empty list. A list with an even count gives the lower one of its two middle values. */
export function middleOf(values: readonly number[]): number | undefined {
  return [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)];
}

/** This function gives the middle value of each time over the rounds. */
export function middleRound(rounds: readonly SlowPhoneRound[], marks: readonly string[]): SlowPhoneResult["middle"] {
  const seen = (values: readonly (number | undefined)[]) => middleOf(values.filter((value) => value !== undefined));
  const times = marks.flatMap((mark) => {
    const time = seen(rounds.map((round) => round.marks[mark]));
    return time === undefined ? [] : [[mark, time] as const];
  });
  return { firstPaintMs: seen(rounds.map((round) => round.firstPaintMs)), pressMs: seen(rounds.map((round) => round.pressMs)), marks: Object.fromEntries(times) };
}

/** The name of the function that gives an event of the page to the check. */
const TELL = "__siteCheckSlowPhone";

/** An event of a page. `at` is a time of the clock of the computer in milliseconds, so the times of two pages compare. */
interface Told {
  kind: "paint" | "press" | "change";
  at: number;
  /** The time from the start of the page, in milliseconds. */
  since: number;
  path: string;
}

/**
 * A script that each page starts before its own scripts. It tells the first paint, a press of a link, and a change of the
 * address in the same page. A page that the browser made ready before the press starts to count at its activation.
 */
const WATCH = `(() => {
  if (window.top !== window) return;
  const tell = (kind, since) => globalThis.${TELL}(JSON.stringify({ kind, since, at: performance.timeOrigin + since, path: location.pathname }));
  new PerformanceObserver((list) => {
    const active = performance.getEntriesByType("navigation")[0]?.activationStart ?? 0;
    for (const entry of list.getEntriesByName("first-contentful-paint")) tell("paint", Math.max(entry.startTime, active));
  }).observe({ type: "paint", buffered: true });
  addEventListener("click", (event) => {
    if (!event.isTrusted) return;
    tell("press", event.timeStamp);
    const from = location.pathname;
    const look = () => {
      if (location.pathname === from) requestAnimationFrame(look);
      else requestAnimationFrame((time) => tell("change", time));
    };
    requestAnimationFrame(look);
  }, { capture: true, once: true });
})()`;

/**
 * This page function finds the first link that leads to a different page of the site, and that a visitor can press. It gives
 * the middle of the link on the screen. It scrolls to a link below the first screen.
 */
const FIND_LINK = `async function (home) {
  for (const link of document.querySelectorAll("a[href]")) {
    const to = new URL(link.href, location.href);
    if (to.origin !== location.origin || !to.pathname.startsWith(home) || to.pathname === location.pathname) continue;
    if (link.hasAttribute("download") || (link.target !== "" && link.target !== "_self")) continue;
    if (/\\.[a-z0-9]+$/i.test(to.pathname) && !to.pathname.endsWith(".html")) continue;
    link.scrollIntoView({ block: "center", behavior: "instant" });
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
    const box = link.getClientRects()[0];
    if (box === undefined) continue;
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const top = document.elementFromPoint(x, y);
    if (top !== null && link.contains(top)) return { x, y };
  }
  scrollTo({ top: 0, behavior: "instant" });
  return null;
}`;

/** This page function waits for a performance mark, and gives its time from the start of the page, or null after `limitMs`. */
const WAIT_FOR_MARK = `async function (name, limitMs) {
  const end = performance.now() + limitMs;
  for (;;) {
    const mark = performance.getEntriesByName(name, "mark")[0];
    if (mark !== undefined) return mark.startTime;
    if (performance.now() > end) return null;
    await new Promise((done) => setTimeout(done, 50));
  }
}`;

/** The input of `measureSlowPhone`. */
export interface SlowPhoneInput extends SlowPhoneOptions {
  /** The browser executable. */
  browser: string;
  /** The built site folder with the path of its home, or the URL of a live site home. */
  site: { out: string; base: string; headers?: Readonly<Record<string, string>> | undefined } | { url: string };
  /** The page, from the site home. */
  page: string;
  settleMs: number;
  /** The time limit of each wait: the load of the page, a mark, and the paint of the next page. */
  timeoutMs: number;
  callMs?: number | undefined;
  log?: ((line: string) => void) | undefined;
}

/**
 * This function measures the page in each round and gives the times. A round with a fault keeps the reason in `problems`, and
 * the next round starts. The function does not throw for a fault of a round.
 */
export async function measureSlowPhone(input: SlowPhoneInput): Promise<SlowPhoneResult> {
  const server = "out" in input.site ? await serve(input.site.out, input.site.base, input.site.headers, { asHost: true }) : undefined;
  const home = new URL(server?.url ?? ("url" in input.site ? input.site.url : ""));
  if (!home.pathname.endsWith("/")) home.pathname += "/";
  const rounds: SlowPhoneRound[] = [];
  try {
    for (let index = 0; index < input.rounds; index += 1) {
      const round: SlowPhoneRound = { marks: {}, problems: [] };
      rounds.push(round);
      try {
        const browser = await launch(input.browser, input.timeoutMs, input.callMs);
        try {
          await measureRound(browser.page, home, input, round);
        } finally {
          await browser.close();
        }
      } catch (error) {
        round.problems.push(error instanceof Error ? error.message : String(error));
      }
      input.log?.(roundLine(input.page, index + 1, round));
    }
  } finally {
    await server?.close();
  }
  return { page: input.page, rounds, middle: middleRound(rounds, input.marks) };
}

/** This function measures one round in a new browser, and writes each time in `round` when it sees it. */
async function measureRound(page: Page, home: URL, input: SlowPhoneInput, round: SlowPhoneRound): Promise<void> {
  const told: Told[] = [];
  /** This function gives the first event that `wanted` accepts, or undefined after the time limit. */
  const hear = async (wanted: (event: Told) => boolean): Promise<Told | undefined> => {
    const end = performance.now() + input.timeoutMs;
    for (;;) {
      const event = told.find(wanted);
      if (event !== undefined || performance.now() > end) return event;
      await new Promise((done) => setTimeout(done, 20));
    }
  };
  page.on("Runtime.bindingCalled", (params) => {
    if (params["name"] === TELL) told.push(JSON.parse(String(params["payload"])) as Told);
  });
  await Promise.all([page.send("Page.enable"), page.send("Runtime.enable"), page.send("Network.enable")]);
  await page.send("Runtime.addBinding", { name: TELL });
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: WATCH });
  await page.send("Emulation.setDeviceMetricsOverride", { width: SLOW_PHONE.width, height: SLOW_PHONE.height, deviceScaleFactor: SLOW_PHONE.scale, mobile: true });
  await page.send("Network.emulateNetworkConditions", { offline: false, latency: SLOW_PHONE.latencyMs, downloadThroughput: SLOW_PHONE.down, uploadThroughput: SLOW_PHONE.up });
  await page.send("Emulation.setCPUThrottlingRate", { rate: SLOW_PHONE.cpu });

  const loaded = page.once("Page.loadEventFired", input.timeoutMs);
  const navigation = (await page.send("Page.navigate", { url: new URL(input.page.replace(/^\/+/, ""), home).href })) as { errorText?: string };
  if (navigation.errorText) throw new Error(`the page did not open: ${navigation.errorText}`);
  await loaded;
  const paint = await hear((event) => event.kind === "paint");
  if (paint === undefined) round.problems.push(`no first paint in ${input.timeoutMs} ms`);
  else round.firstPaintMs = Math.round(paint.since);
  for (const mark of input.marks) {
    const time = await page.call<number | null>(WAIT_FOR_MARK, mark, input.timeoutMs);
    if (time === null) round.problems.push(`no mark ${mark} in ${input.timeoutMs} ms`);
    else round.marks[mark] = Math.round(time);
  }

  await new Promise((done) => setTimeout(done, input.settleMs));
  const link = await page.call<{ x: number; y: number } | null>(FIND_LINK, home.pathname);
  if (link === null) {
    round.problems.push("the page has no link to a different page of the site that a visitor can press");
    return;
  }
  const mouse = { ...link, button: "left", clickCount: 1 };
  await page.send("Input.dispatchMouseEvent", { ...mouse, type: "mousePressed" });
  await page.send("Input.dispatchMouseEvent", { ...mouse, type: "mouseReleased" });
  const press = await hear((event) => event.kind === "press");
  const next = press === undefined ? undefined : await hear((event) => event.kind !== "press" && event.at > press.at && event.path !== press.path);
  if (press === undefined || next === undefined) {
    round.problems.push(`no paint of a next page in ${input.timeoutMs} ms after the press on a link`);
    return;
  }
  round.pressMs = Math.round(next.at - press.at);
  round.next = next.path;
}

/** This function gives a time as text, or `none`. */
const ms = (time: number | undefined): string => (time === undefined ? "none" : `${time} ms`);

/** This function gives the log line of a round. */
function roundLine(page: string, index: number, round: SlowPhoneRound): string {
  const marks = Object.entries(round.marks).map(([mark, time]) => ` ${mark}=${time} ms`);
  const next = round.next === undefined ? "" : ` to ${round.next}`;
  return `slow phone ${page} round ${index}: first paint ${ms(round.firstPaintMs)}, press ${ms(round.pressMs)}${next}${marks.join("")}${round.problems.map((problem) => `\n  ~ ${problem}`).join("")}`;
}

/**
 * This function gives the lines of the Markdown summary of the pass: a table with a row for each time, and each problem one
 * time. `cell` makes a text safe for a cell.
 */
export function slowPhoneLines(result: SlowPhoneResult, cell: (text: string) => string): string[] {
  const row = (name: string, middle: number | undefined, times: readonly (number | undefined)[]) => `| ${name} | ${ms(middle)} | ${times.map((time) => time ?? "none").join(", ")} |`;
  const next = result.rounds.find((round) => round.next !== undefined)?.next;
  const names = [...new Set(result.rounds.flatMap((round) => Object.keys(round.marks)))];
  return [
    `The times of \`${cell(result.page)}\` on a slow phone: ${SLOW_PHONE.latencyMs} ms for each request, 1.6 Mbit/s and a CPU slowdown of ${SLOW_PHONE.cpu}. They do not fail the check.`,
    "",
    "| Time | Middle round | Each round (ms) |",
    "| --- | ---: | --- |",
    row("First paint", result.middle.firstPaintMs, result.rounds.map((round) => round.firstPaintMs)),
    row(`Press to the next page${next === undefined ? "" : ` (\`${cell(next)}\`)`}`, result.middle.pressMs, result.rounds.map((round) => round.pressMs)),
    ...names.map((name) => row(`Mark \`${cell(name)}\``, result.middle.marks[name], result.rounds.map((round) => round.marks[name]))),
    "",
    ...[...new Set(result.rounds.flatMap((round) => round.problems))].map((problem) => `- ${cell(problem)}`),
    ...(result.rounds.some((round) => round.problems.length > 0) ? [""] : []),
  ];
}
