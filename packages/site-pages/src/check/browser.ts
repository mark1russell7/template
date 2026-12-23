/**
 * A small client of the Chrome DevTools protocol for the `check` command. It starts a Chromium
 * browser (Chrome, Edge or the Chromium of Playwright) in headless mode and drives one page. It
 * uses only Node.js, so the check needs no package install.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { atProcessEnd, stopChild } from "./process-end.ts";

/** The paths that `findBrowser` examines after the option and the Playwright folder. */
function systemBrowsers(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === "win32") {
    const roots = [env["PROGRAMFILES"], env["PROGRAMFILES(X86)"], env["LOCALAPPDATA"]].filter((root): root is string => !!root);
    return roots.flatMap((root) => [join(root, "Google/Chrome/Application/chrome.exe"), join(root, "Microsoft/Edge/Application/msedge.exe")]);
  }
  if (platform === "darwin") {
    return ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"];
  }
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"];
  const dirs = (env["PATH"] ?? "").split(delimiter).filter(Boolean);
  return names.flatMap((name) => dirs.map((dir) => join(dir, name)));
}

/** The Chromium of the newest `chromium-<n>` folder of Playwright, or undefined. */
function playwrightChromium(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string | undefined {
  const root =
    env["PLAYWRIGHT_BROWSERS_PATH"] ||
    (platform === "win32" ? join(env["LOCALAPPDATA"] ?? homedir(), "ms-playwright") : platform === "darwin" ? join(homedir(), "Library/Caches/ms-playwright") : join(homedir(), ".cache/ms-playwright"));
  if (!existsSync(root)) return undefined;
  const builds = readdirSync(root)
    .map((name) => /^chromium-(\d+)$/.exec(name))
    .filter((match): match is RegExpExecArray => match !== null)
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  for (const [folder] of builds) {
    for (const sub of readdirSync(join(root, folder))) {
      const candidates =
        platform === "win32"
          ? [join(root, folder, sub, "chrome.exe")]
          : platform === "darwin"
            ? [join(root, folder, sub, "Chromium.app/Contents/MacOS/Chromium"), join(root, folder, sub, "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")]
            : [join(root, folder, sub, "chrome")];
      const found = candidates.find((file) => existsSync(file));
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * This function finds a Chromium browser. It examines the given path, then `$SITE_CHECK_BROWSER`,
 * then the newest Chromium of Playwright, then a Chrome or an Edge of the system.
 *
 * @returns the path of the executable, or undefined when there is none
 */
export function findBrowser(given?: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | undefined {
  const named = given || env["SITE_CHECK_BROWSER"];
  if (named) return named;
  return playwrightChromium(platform, env) ?? systemBrowsers(platform, env).find((file) => existsSync(file));
}

/**
 * The default time limit of one call of the DevTools protocol, in milliseconds. A call with no reply in this time fails.
 * Thus a hung page fails its view, and the job limit does not stop the check.
 */
export const CALL_LIMIT_MS = 60_000;

/** This error tells that a call of the DevTools protocol got no reply in its time limit. The page can be hung. */
export class NoReplyError extends Error {}

/** A message of the DevTools protocol. */
interface Message {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message: string };
}

/** An event handler of a page. */
type Listener = (params: Record<string, unknown>) => void;

/** The reply of `Runtime.evaluate` and `Runtime.callFunctionOn` with `returnByValue`. */
interface Reply {
  result?: { value?: unknown };
  exceptionDetails?: { text?: string; exception?: { description?: string } };
}

/** One page of a started browser. */
export interface Page {
  /**
   * This function sends a command of the protocol and returns its result. With `sessionId`, the command goes to a target
   * that `Target.setAutoAttach` attached, for example a worker of the page.
   */
  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<Record<string, unknown>>;
  /** This function calls the listener on each event of the method, also on the events of the attached targets. */
  on(method: string, listener: Listener): void;
  /**
   * This function calls the listener on the next event of the method, or rejects after `ms`. A rejection that the caller
   * does not await yet does not end the process.
   */
  once(method: string, ms: number): Promise<Record<string, unknown>>;
  /** This function evaluates the expression in the page, and waits for a promise. */
  evaluate<T>(expression: string): Promise<T>;
  /**
   * This function calls the function `source` in the page with the values `args`, and waits for a promise. The values go
   * to the page as the arguments of the call (`Runtime.callFunctionOn`), not as text of the code. Thus a value from a URL
   * or from a page cannot change the code.
   */
  call<T>(source: string, ...args: readonly CallValue[]): Promise<T>;
}

/** A value that {@link Page.call} gives to a function in the page. It goes to the page as JSON. */
export type CallValue = string | number | boolean | null | readonly CallValue[] | { readonly [key: string]: CallValue };

/** A started browser. */
export interface Browser {
  page: Page;
  /** This function stops the browser and removes its profile. */
  close(): Promise<void>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The default wait for the DevTools port of a started browser, in milliseconds. */
export const LAUNCH_WAIT_MS = 30_000;

/**
 * This function gives the one wait of a browser launch, in milliseconds. It reads `$SITE_CHECK_LAUNCH_MS` when the value is a
 * positive whole number, and else it gives `LAUNCH_WAIT_MS`. A busy runner sets a longer wait with this variable.
 */
export function launchWaitMs(env: NodeJS.ProcessEnv = process.env): number {
  const text = env["SITE_CHECK_LAUNCH_MS"]?.trim() ?? "";
  const value = /^\d+$/.test(text) ? Number(text) : 0;
  return Number.isSafeInteger(value) && value > 0 ? value : LAUNCH_WAIT_MS;
}

/** The most characters of the output of the browser that an error shows. The last lines of the output have the cause. */
const OUTPUT_KEPT = 2000;

/** The line that Chromium writes when it cannot open its DevTools port. It then stays alive with no port, so no wait helps. */
const NO_PORT_LINE = /cannot start http server for devtools/i;

/** This error tells that a started browser wrote no DevTools port in the wait. A busy machine can cause it, so `launch` tries once more. */
export class NoPortError extends Error {}

/**
 * This function starts the browser in headless mode with a new profile, and connects to its page.
 * The browser picks a free port, so two checks can run at the same time.
 *
 * The wait for the DevTools port is `timeoutMs`, and by default the one setting of `launchWaitMs`. When the browser writes no
 * port in the wait, this function stops it, makes a new profile folder, and starts the browser one more time. A second start
 * with no port fails. A browser that stops or does not start fails at once, with no new try. A browser that writes that it
 * cannot open its port ends the wait at once. Each error has the last lines that the browser wrote to its standard error.
 *
 * Each call of the page gets no more than `callMs` for its reply (see `CALL_LIMIT_MS`).
 *
 * The browser also stops when this process ends with no call of `close`: by an uncaught error, by `process.exit` or by a signal.
 * Only a `SIGKILL` of this process can leave the browser.
 *
 * @throws Error when the browser does not start in `timeoutMs`, also after the second start
 */
export async function launch(executable: string, timeoutMs: number = launchWaitMs(), callMs: number = CALL_LIMIT_MS): Promise<Browser> {
  try {
    return await launchOnce(executable, timeoutMs, callMs);
  } catch (error) {
    if (!(error instanceof NoPortError)) throw error;
    process.stderr.write(`site-pages check: ${error.message}, so the check starts the browser one more time with a new profile\n`);
    return launchOnce(executable, timeoutMs, callMs);
  }
}

async function launchOnce(executable: string, timeoutMs: number, callMs: number): Promise<Browser> {
  const profile = mkdtempSync(join(tmpdir(), "site-check-"));
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    // With no graphics card, Chromium on Windows and macOS gives no WebGL to a page. This flag gives WebGL in software.
    // Thus a page with a 3D picture shows the same picture on each system. The check opens only the pages of the built site.
    "--enable-unsafe-swiftshader",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-sync",
    "--hide-scrollbars",
    "--mute-audio",
    // The sandbox of Chromium needs user namespaces, which Ubuntu 24.04 refuses to a browser that the
    // system did not install. Playwright also starts Chromium with no sandbox.
    ...(process.platform === "linux" ? ["--no-sandbox"] : []),
    "about:blank",
  ];
  const child: ChildProcess = spawn(executable, args, { stdio: ["ignore", "ignore", "pipe"] });
  let exited: string | undefined;
  // The listener reads the output for the full life of the browser, because a full pipe stops the browser.
  let output = "";
  child.stderr?.setEncoding("utf8").on("data", (text: string) => (output = (output + text).slice(-OUTPUT_KEPT)));
  const withOutput = (message: string) => (output.trim() === "" ? message : `${message}. The browser wrote:\n${output.trim()}`);
  child.once("exit", (code, signal) => (exited = `the browser stopped (code ${code}, signal ${signal})`));
  child.once("error", (error) => (exited = `the browser did not start: ${error.message}`));
  const closed = new Promise((resolve) => child.once("close", resolve));
  const forget = atProcessEnd(() => {
    child.kill("SIGKILL");
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // The process ends now. The profile is in the temporary folder, and a profile that stays there changes no result.
    }
  });
  const stop = async () => {
    // The end of the process keeps its hold on the browser until the browser is gone, so a signal in this wait also stops it.
    await stopChild(child);
    forget();
    // A child process of the browser can keep the pipe open after the stop. An open pipe keeps this process alive.
    child.stderr?.destroy();
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (error) {
      // On Windows, a child process of the browser can keep a file of the profile open for some seconds after the stop.
      // A profile that stays in the temporary folder does not change the result, so the check continues with a warning.
      process.stderr.write(`site-pages check: the browser profile ${profile} stays in the temporary folder: ${error instanceof Error ? error.message : String(error)}\n`);
    }
  };
  try {
    const portFile = join(profile, "DevToolsActivePort");
    const end = Date.now() + timeoutMs;
    let port = "";
    while (port === "") {
      if (exited !== undefined) {
        // The last output can come after the exit.
        await Promise.race([closed, sleep(500)]);
        throw new Error(withOutput(`${executable}: ${exited}`));
      }
      if (NO_PORT_LINE.test(output)) throw new NoPortError(withOutput(`${executable}: the browser cannot open its DevTools port`));
      if (Date.now() > end) throw new NoPortError(withOutput(`${executable}: no DevTools port after ${timeoutMs} ms`));
      if (existsSync(portFile)) port = readFileSync(portFile, "utf8").split("\n")[0]?.trim() ?? "";
      if (port === "") await sleep(100);
    }
    let target: { type: string; webSocketDebuggerUrl: string } | undefined;
    while (target === undefined) {
      const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
      target = list.find((entry) => entry.type === "page");
      if (target === undefined) {
        if (Date.now() > end) throw new Error(`${executable}: no page target after ${timeoutMs} ms`);
        await sleep(100);
      }
    }
    const page = await connect(target.webSocketDebuggerUrl, callMs);
    return {
      page: page.page,
      close: async () => {
        page.close();
        await stop();
      },
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

async function connect(url: string, callMs: number): Promise<{ page: Page; close: () => void }> {
  const socket = new WebSocket(url);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", () => reject(new Error(`no connection to ${url}`)), { once: true });
  });
  let sequence = 0;
  const pending = new Map<number, { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void }>();
  const listeners = new Map<string, Listener[]>();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as Message;
    if (message.id !== undefined) {
      const call = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) call?.reject(new Error(message.error.message));
      else call?.resolve(message.result ?? {});
    } else if (message.method) {
      for (const listener of listeners.get(message.method) ?? []) listener(message.params ?? {});
    }
  });
  socket.addEventListener("close", () => {
    for (const call of pending.values()) call.reject(new Error("the browser closed the connection"));
    pending.clear();
  });
  const page: Page = {
    send: (method, params = {}, sessionId) =>
      new Promise((resolve, reject) => {
        const id = ++sequence;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new NoReplyError(`the browser did not answer ${method} in ${callMs} ms`));
        }, callMs);
        const done = () => clearTimeout(timer);
        pending.set(id, {
          resolve: (value) => (done(), resolve(value)),
          reject: (error) => (done(), reject(error)),
        });
        socket.send(JSON.stringify(sessionId === undefined ? { id, method, params } : { id, method, params, sessionId }));
      }),
    on: (method, listener) => listeners.set(method, [...(listeners.get(method) ?? []), listener]),
    once: (method, ms) => {
      const event = new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => {
          remove();
          reject(new Error(`no ${method} after ${ms} ms`));
        }, ms);
        const listener: Listener = (params) => {
          clearTimeout(timer);
          remove();
          resolve(params);
        };
        const remove = () => listeners.set(method, (listeners.get(method) ?? []).filter((entry) => entry !== listener));
        page.on(method, listener);
      });
      // A caller starts the wait before its command, for example Page.navigate, and awaits the wait after the command.
      // When the command takes longer than `ms`, the wait rejects first. This handler stops that rejection from ending the
      // process with no report. The caller still gets the error when it awaits the wait.
      event.catch(() => undefined);
      return event;
    },
    evaluate: async <T>(expression: string): Promise<T> => {
      const reply = (await page.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })) as Reply;
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text ?? "the expression failed");
      return reply.result?.value as T;
    },
    call: async <T>(source: string, ...args: readonly CallValue[]): Promise<T> => {
      // The global object of the page is the target of the call. A new page after a navigation has a new one.
      const target = (await page.send("Runtime.evaluate", { expression: "globalThis" })) as { result?: { objectId?: string } };
      const reply = (await page.send("Runtime.callFunctionOn", {
        functionDeclaration: source,
        objectId: target.result?.objectId,
        arguments: args.map((value) => ({ value })),
        awaitPromise: true,
        returnByValue: true,
      })) as Reply;
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text ?? "the function failed");
      return reply.result?.value as T;
    },
  };
  return { page, close: () => socket.close() };
}
