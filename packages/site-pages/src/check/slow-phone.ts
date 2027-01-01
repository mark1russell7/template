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
 * A third time is possible: the work of the main thread for one frame of a moving picture, for example after a key press.
 *
 * With no file of limits, the pass is a measure and does not fail the check. With the file, it is a gate (`slow-phone-limits.ts`).
 * Then it measures two arms of the same build. The limits come from earlier runs on the same kind of computer.
 *
 * The pass throttles the page. The requests of a service worker have no throttle.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isRecord } from "@mark1russell7/optional/read";
import { launch, type Page } from "./browser.ts";
import { serve } from "./serve.ts";
import { readSlowPhoneLimits, SLOW_PHONE_ARM_ROUNDS, slowPhoneGate, slowPhoneGateLines, slowPhoneGateTable, type SlowPhoneGate, type SlowPhoneLimits } from "./slow-phone-limits.ts";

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

/**
 * How the pass shows the picture that it measures for the frame time. The pass opens the page again, and it waits for the marks.
 * Then it does the steps of these fields in their order. With no field, it measures the page as it is.
 */
export interface SlowPhoneFrame {
  /** The CSS selector of the element that gets the focus. */
  focus?: string | undefined;
  /** The key to press: one letter, one digit, `Enter` or `Space`. */
  key?: string | undefined;
  /** The CSS selector that matches when the picture is there. */
  ready?: string | undefined;
}

/** The settings of the slow phone pass. */
export interface SlowPhoneOptions {
  /** The count of rounds: an odd whole number, so one round is the middle one. With `limits`, each of the two arms has this count. */
  rounds: number;
  /** The names of performance marks of the page (`performance.mark`), for example the first frame of a 3D picture. */
  marks: readonly string[];
  /** The steps to the moving picture of the frame time. With no value, the pass does not measure it. */
  frame?: SlowPhoneFrame | undefined;
  /** The limits of the times. With them, the pass measures two arms and can fail the check. */
  limits?: SlowPhoneLimits | undefined;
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
  /** The time of the main thread for one frame, with the slow CPU. The work of the graphics card is not in it. */
  frameMs?: number | undefined;
  /** The arm of the round, when the pass has limits. */
  arm?: "a" | "b" | undefined;
  /** The reason why a time is absent. */
  problems: string[];
}

/** The result of the slow phone pass. */
export interface SlowPhoneResult {
  page: string;
  rounds: SlowPhoneRound[];
  /** The middle value of each time over the rounds that have it. */
  middle: { firstPaintMs?: number | undefined; pressMs?: number | undefined; frameMs?: number | undefined; marks: Record<string, number> };
  /** The result of the gate, when the pass has limits. */
  gate?: SlowPhoneGate | undefined;
}

/** The fields of `SlowPhoneFrame`. */
const FRAME_FIELDS = ["focus", "key", "ready"] as const;

/** This function gives the problem of a count of rounds, or undefined for a correct count. */
function roundsProblem(rounds: unknown, gated: boolean, where: string): Error | undefined {
  if (typeof rounds !== "number" || !Number.isInteger(rounds) || rounds < 1 || rounds > SLOW_PHONE_MAX_ROUNDS || rounds % 2 === 0) return new Error(`${where}: rounds must be an odd whole number from 1 to ${SLOW_PHONE_MAX_ROUNDS}, not ${JSON.stringify(rounds)}`);
  if (gated && rounds < SLOW_PHONE_ARM_ROUNDS) return new Error(`${where}: rounds must be ${SLOW_PHONE_ARM_ROUNDS} or more with a file of limits, not ${rounds}`);
  return undefined;
}

/** This function checks the field `frame`. */
function frameProblem(frame: unknown, where: string): Error | undefined {
  if (!isRecord(frame)) return new Error(`${where}: frame must be an object with the fields ${FRAME_FIELDS.join(", ")}`);
  const unknown = Object.keys(frame).find((field) => !FRAME_FIELDS.some((known) => known === field));
  if (unknown !== undefined) return new Error(`${where}: frame has the field ${JSON.stringify(unknown)}: the fields are ${FRAME_FIELDS.join(", ")}`);
  for (const field of FRAME_FIELDS) {
    if (frame[field] !== undefined && (typeof frame[field] !== "string" || frame[field] === "")) return new Error(`${where}: ${field} of frame must be a text`);
  }
  if (typeof frame["key"] === "string" && keyOf(frame["key"]) === undefined) return new Error(`${where}: key of frame must be one letter, one digit, Enter or Space, not ${JSON.stringify(frame["key"])}`);
  return undefined;
}

/**
 * This function gives the settings with a different count of rounds, for the option `--slow-phone`. With no settings, it gives
 * settings with the rounds only.
 */
export function withRounds(options: SlowPhoneOptions | undefined, rounds: unknown, where: string): SlowPhoneOptions | Error {
  return roundsProblem(rounds, options?.limits !== undefined, where) ?? { marks: [], ...options, rounds: rounds as number };
}

/**
 * This function checks the settings of the pass. `where` names their source in the message. The field `limits` is the path of
 * a file from the folder `cwd`, and the function reads the file.
 */
export function slowPhoneOptions(value: unknown, where: string, cwd = "."): SlowPhoneOptions | Error {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return new Error(`${where} must be an object with the field rounds, not ${JSON.stringify(value)}`);
  const { rounds, marks = [], frame, limits, ...others } = value as Record<string, unknown>;
  const unknown = Object.keys(others);
  if (unknown.length > 0) return new Error(`${where} has the field ${JSON.stringify(unknown[0])}: the fields are rounds, marks, frame and limits`);
  const wrong = roundsProblem(rounds, limits !== undefined, where) ?? (frame === undefined ? undefined : frameProblem(frame, where));
  if (wrong !== undefined) return wrong;
  if (!Array.isArray(marks) || !marks.every((mark): mark is string => typeof mark === "string" && mark !== "")) return new Error(`${where}: marks must be a list of names of performance marks`);
  const options: SlowPhoneOptions = { rounds: rounds as number, marks, ...(frame === undefined ? {} : { frame: frame as SlowPhoneFrame }) };
  if (limits === undefined) return options;
  if (typeof limits !== "string" || limits === "") return new Error(`${where}: limits must be the path of a file`);
  const names = ["firstPaint", "press", ...(frame === undefined ? [] : ["frame"]), ...marks.map((mark) => `mark:${mark}`)];
  const read = readSlowPhoneLimits(resolve(cwd, limits), names, limits);
  return read instanceof Error ? read : { ...options, limits: read };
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
  return value === undefined ? undefined : slowPhoneOptions(value, "the field sitePages.slowPhone of package.json", cwd);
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
  return { firstPaintMs: seen(rounds.map((round) => round.firstPaintMs)), pressMs: seen(rounds.map((round) => round.pressMs)), frameMs: seen(rounds.map((round) => round.frameMs)), marks: Object.fromEntries(times) };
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

/** The count of frames of the frame time, and the wait before them, so the start of the picture is not in the time. */
const FRAMES = 90;
const WARM_MS = 1_000;

/** This page function waits for a match of a CSS selector, and tells if it came before `limitMs`. With `focus`, the match gets the focus. */
const WAIT_FOR_MATCH = `async function (selector, focus, limitMs) {
  const end = performance.now() + limitMs;
  for (;;) {
    const match = document.querySelector(selector);
    if (match !== null) {
      if (focus) match.focus();
      return true;
    }
    if (performance.now() > end) return false;
    await new Promise((done) => setTimeout(done, 50));
  }
}`;

/** This page function waits for the load of its page, and tells if it came before `limitMs`. */
const WAIT_FOR_LOAD = `async function (limitMs) {
  const end = performance.now() + limitMs;
  while (document.readyState !== "complete") {
    if (performance.now() > end) return false;
    await new Promise((done) => setTimeout(done, 50));
  }
  return true;
}`;

/** This page function waits for a count of frames. */
const WAIT_FRAMES = `async function (count) {
  for (let left = count; left > 0; left -= 1) await new Promise((done) => requestAnimationFrame(done));
}`;

/** This function gives the fields of a key event of the DevTools protocol, or undefined for a key that the pass does not know. */
export function keyOf(key: string): { key: string; code: string; text: string; windowsVirtualKeyCode: number } | undefined {
  if (key === "Enter") return { key, code: key, text: "\r", windowsVirtualKeyCode: 13 };
  if (key === "Space") return { key: " ", code: key, text: " ", windowsVirtualKeyCode: 32 };
  if (!/^[a-zA-Z0-9]$/.test(key)) return undefined;
  const upper = key.toUpperCase();
  return { key, code: `${/\d/.test(key) ? "Digit" : "Key"}${upper}`, text: key, windowsVirtualKeyCode: upper.charCodeAt(0) };
}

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
    const arms = input.limits === undefined ? 1 : 2;
    for (let index = 0; index < input.rounds * arms; index += 1) {
      const round: SlowPhoneRound = { marks: {}, problems: [] };
      // The order of the arms turns in each pair (a b, b a), so a computer that becomes slower does not load one arm.
      if (arms === 2) round.arm = (index % 2 === 0) === (Math.floor(index / 2) % 2 === 0) ? "a" : "b";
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
  const gate = input.limits === undefined ? undefined : slowPhoneGate(input.limits, rounds);
  for (const line of gate === undefined ? [] : slowPhoneGateLines(gate)) input.log?.(line);
  return { page: input.page, rounds, middle: middleRound(rounds, input.marks), ...(gate === undefined ? {} : { gate }) };
}

/** This function gives the time of all tasks of the main thread of the page since its start, in milliseconds. */
async function taskMs(page: Page): Promise<number> {
  const { metrics } = (await page.send("Performance.getMetrics")) as unknown as { metrics: readonly { name: string; value: number }[] };
  const task = metrics.find(({ name }) => name === "TaskDuration");
  if (task === undefined) throw new Error("the browser gives no TaskDuration, so the frame has no time");
  return task.value * 1_000;
}

/** This function opens the page again, does the steps to its moving picture, and writes the time of one frame in `round`. */
async function measureFrame(page: Page, url: string, frame: SlowPhoneFrame, input: SlowPhoneInput, round: SlowPhoneRound): Promise<void> {
  // The next page of the press can still load, and its load event looks the same. Thus the new page itself tells its load.
  const navigation = (await page.send("Page.navigate", { url })) as { errorText?: string };
  if (navigation.errorText) throw new Error(`no frame time: the page did not open: ${navigation.errorText}`);
  if (!(await page.call<boolean>(WAIT_FOR_LOAD, input.timeoutMs))) {
    round.problems.push(`no frame time: no load in ${input.timeoutMs} ms`);
    return;
  }
  for (const mark of input.marks) {
    if ((await page.call<number | null>(WAIT_FOR_MARK, mark, input.timeoutMs)) !== null) continue;
    round.problems.push(`no frame time: no mark ${mark} in ${input.timeoutMs} ms`);
    return;
  }
  if (frame.focus !== undefined && !(await page.call<boolean>(WAIT_FOR_MATCH, frame.focus, true, input.timeoutMs))) {
    round.problems.push(`no frame time: no element ${frame.focus} in ${input.timeoutMs} ms`);
    return;
  }
  const key = frame.key === undefined ? undefined : keyOf(frame.key);
  if (key !== undefined) {
    await page.send("Input.dispatchKeyEvent", { ...key, type: "keyDown" });
    await page.send("Input.dispatchKeyEvent", { key: key.key, code: key.code, windowsVirtualKeyCode: key.windowsVirtualKeyCode, type: "keyUp" });
  }
  if (frame.ready !== undefined && !(await page.call<boolean>(WAIT_FOR_MATCH, frame.ready, false, input.timeoutMs))) {
    round.problems.push(`no frame time: no element ${frame.ready} in ${input.timeoutMs} ms`);
    return;
  }
  await new Promise((done) => setTimeout(done, WARM_MS));
  await page.send("Performance.enable");
  const before = await taskMs(page);
  await page.call(WAIT_FRAMES, FRAMES);
  round.frameMs = Math.round((((await taskMs(page)) - before) * 100) / FRAMES) / 100;
}

/** This function measures one round in a new browser, and writes each time in `round` when it sees it. */
async function measureRound(page: Page, home: URL, input: SlowPhoneInput, round: SlowPhoneRound): Promise<void> {
  const url = new URL(input.page.replace(/^\/+/, ""), home).href;
  await measureLoad(page, url, home, input, round);
  if (input.frame !== undefined) await measureFrame(page, url, input.frame, input, round);
}

/** This function measures the load of the page and the press on a link. */
async function measureLoad(page: Page, url: string, home: URL, input: SlowPhoneInput, round: SlowPhoneRound): Promise<void> {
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
  const navigation = (await page.send("Page.navigate", { url })) as { errorText?: string };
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
  const frame = round.frameMs === undefined ? "" : `, frame ${ms(round.frameMs)}`;
  return `slow phone ${page} round ${index}${round.arm ?? ""}: first paint ${ms(round.firstPaintMs)}, press ${ms(round.pressMs)}${next}${frame}${marks.join("")}${round.problems.map((problem) => `\n  ~ ${problem}`).join("")}`;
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
    `The times of \`${cell(result.page)}\` on a slow phone: ${SLOW_PHONE.latencyMs} ms for each request, 1.6 Mbit/s and a CPU slowdown of ${SLOW_PHONE.cpu}.${result.gate === undefined ? " They do not fail the check." : ""}`,
    "",
    "| Time | Middle round | Each round (ms) |",
    "| --- | ---: | --- |",
    row("First paint", result.middle.firstPaintMs, result.rounds.map((round) => round.firstPaintMs)),
    row(`Press to the next page${next === undefined ? "" : ` (\`${cell(next)}\`)`}`, result.middle.pressMs, result.rounds.map((round) => round.pressMs)),
    ...(result.rounds.some((round) => round.frameMs !== undefined) ? [row("Main thread for one frame", result.middle.frameMs, result.rounds.map((round) => round.frameMs))] : []),
    ...names.map((name) => row(`Mark \`${cell(name)}\``, result.middle.marks[name], result.rounds.map((round) => round.marks[name]))),
    "",
    ...[...new Set(result.rounds.flatMap((round) => round.problems))].map((problem) => `- ${cell(problem)}`),
    ...(result.rounds.some((round) => round.problems.length > 0) ? [""] : []),
    ...(result.gate === undefined ? [] : slowPhoneGateTable(result.gate, cell)),
  ];
}
