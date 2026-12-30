// The button finder of a probe, on a real page in a headless Chromium. The probe is the text of a file of a site.
import { chromium, type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findBrowser } from "./browser.ts";
import { probeExpression, type ProbeCheck } from "./measure.ts";
import { probeScript } from "./probe.ts";

const executable = findBrowser();
if (executable === undefined && process.env["CI"]) throw new Error("CI has no Chromium browser for the test of the button finder");

/** Two rows with a button of the same text, a text with a line break and an icon, and two copies of a card. */
const PAGE = `<!doctype html><html lang="en"><body>
<div id="one"><button>Reset</button><button>1+1=2?</button><button>
    <span aria-hidden="true">★</span> A long
    name</button><a href="#x">A link</a></div>
<div id="two"><button>Reset</button></div>
<div id="empty"></div>
<div class="card"><button>Add</button></div><div class="card"><button>Drop</button></div>
<output id="out"></output>
<script>for (const one of document.querySelectorAll("button")) one.addEventListener("click", () => { document.getElementById("out").textContent += one.parentElement.id + ":" + one.textContent.replace(/\\s+/g, " ").trim() + ";"; });</script>
</body></html>`;

const HEAD = `import type { ProbeHelpers } from "@mark1russell7/site-pages/probe";
declare const { check, $, button, click }: ProbeHelpers;
`;

describe.skipIf(executable === undefined)("the function button of a probe", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: executable ?? "" });
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
  });

  async function run(source: string): Promise<ProbeCheck[]> {
    const page = await browser.newPage();
    try {
      await page.setContent(PAGE);
      return await page.evaluate<ProbeCheck[]>(probeExpression(probeScript(HEAD + source)));
    } finally {
      await page.close();
    }
  }

  it("finds the button of the area by its full text, with each run of spaces as one space", async () => {
    const checks = await run(`click(button("#two", "Reset"));
click(button("#one", "1+1=2?"));
click(button("#one", "★ A long name"));
click(button(".card", "Drop"));
click(button($("#one") as HTMLElement, "Reset"));
check("the clicks", true, $("#out")?.textContent);`);
    expect(checks).toEqual([{ name: "the clicks", ok: true, detail: "two:Reset;one:1+1=2?;one:★ A long name;:Drop;one:Reset;" }]);
  }, 30_000);

  it.each([
    ["a text that no button of the area has", `button("#two", "Drop")`, `no button "Drop" in #two. The buttons are: "Reset"`],
    ["a part of a text", `button("#one", "A long")`, `no button "A long" in #one. The buttons are: "Reset", "1+1=2?", "★ A long name"`],
    ["the text of a link", `button("#one", "A link")`, `no button "A link" in #one.`],
    ["an area with no button", `button("#empty", "Reset")`, "The buttons are: none"],
    ["a selector with no element", `button("#none", "Reset")`, "no element: #none"],
    ["an element that is absent", `button($("#none") as HTMLElement, "Reset")`, "no element: null"],
  ])("stops the probe and names the cause: %s", async (_, call, message) => {
    const checks = await run(`click(${call});\ncheck("after", true);`);
    expect(checks.map(({ name, ok }) => ({ name, ok }))).toEqual([{ name: "the probe runs to its end", ok: false }]);
    expect(checks[0]?.detail).toContain(message);
  }, 30_000);

  it("gives way to a function of the site with the same name", async () => {
    const own = `import type { ProbeHelpers } from "@mark1russell7/site-pages/probe";
declare const { check }: ProbeHelpers;
const button = (copy: string): string => "own " + copy;
check("own", button("a") === "own a");`;
    const page = await browser.newPage();
    expect(await page.evaluate(probeExpression(probeScript(own)))).toEqual([{ name: "own", ok: true }]);
    await page.close();
  }, 30_000);
});
