/**
 * The probe of the home page. The site check of the Pages workflow starts it in a browser at each width, before the
 * deploy. A failed check stops the deploy.
 *
 * The site check reads this TypeScript file directly. It removes the types, and it starts the
 * result as the body of an async function.
 */

import type { ProbeHelpers } from "@mark1russell7/site-pages/probe";

// The site check gives these helpers to the probe.
declare const { check, until, $, $$, type, click }: ProbeHelpers;

const files = (): string[] => $$("#tree .file").map((li) => li.getAttribute("data-path") ?? "");
const code = (): string => $("#code")?.textContent ?? "";
const field = (selector: string): Element => {
  const el = $(selector);
  if (el === null) throw new Error(`The page has no ${selector}.`);
  return el;
};

check("the page shows the seven presets of the CLI", await until(() => $$("#presets [data-preset]").length >= 7), $$("#presets [data-preset]").map((b) => b.getAttribute("data-preset")).join(", "));

click('[data-preset="react"]');
type(field("#pkg-name"), "probe-web");
check("the preset react writes package.json, tsconfig.json and src/index.ts", await until(() => ["package.json", "tsconfig.json", "src/index.ts"].every((path) => files().includes(path))), files().join(", "));
const typed = $<HTMLInputElement>("#pkg-name")?.value;
check("the command names the package and the preset", typed === "probe-web" && $("#cmd-preset")?.textContent === "react", `${typed} --preset=${$("#cmd-preset")?.textContent}`);

click('#tree [data-path="package.json"]');
check("package.json names the typed package name", await until(() => code().includes('"name": "@acme/probe-web"')), code().slice(0, 200));
check("the tree root is the folder of the package", $("#tree-root")?.textContent === "packages/probe-web/", $("#tree-root")?.textContent);

click('#tree [data-path="tsconfig.json"]');
check("tsconfig.json extends the react config of cue", await until(() => code().includes("cue/ts/config/react.json")), code().slice(0, 200));
check("the lines that differ from node have a mark", $$("#code .line.diff").length > 0, `${$$("#code .line.diff").length} marked lines`);
check("react installs react and react-dom after it writes the files", ($("#install")?.textContent ?? "").includes("react react-dom"), $("#install")?.textContent);

click('[data-preset="service"]');
check("the preset service adds src/main.ts as a new file", await until(() => $('#tree [data-path="src/main.ts"]')?.classList.contains("added") === true), files().join(", "));

type(field("#pkg-name"), "Not A Name");
check("the page tells when the CLI refuses a name", await until(() => $("#name-error")?.hasAttribute("hidden") === false), $("#name-error")?.textContent);
type(field("#pkg-name"), "web");

// The workflow explorer: the shared Pages workflow on a pull request.
const job = (id: string): string => $(`#wf-jobs [data-job="${id}"]`)?.className ?? "";
const step = (label: string): string => $$("#wf-jobs .step").find((li) => li.getAttribute("data-step") === label)?.className ?? "";
const pick = (name: string): HTMLInputElement | null => $<HTMLInputElement>(`#wf-inputs [data-input="${name}"]`);
const select = field("#wf-file") as HTMLSelectElement;
select.value = "reusable-pages.yml";
select.dispatchEvent(new Event("change", { bubbles: true }));
click('[data-event="pull_request"]');
check("the explorer shows the jobs ref, build and deploy of the Pages workflow", await until(() => job("ref") !== "" && job("build") !== "" && job("deploy") !== ""), $$("#wf-jobs [data-job]").map((j) => j.getAttribute("data-job")).join(", "));
// The job ref decides at run time if the commit builds, so the steps of the job build show "the run decides".
const GREEN_MAIN = "./.shared-actions/.github/actions/green-main";
check("a pull request reads no CI state", await until(() => step(GREEN_MAIN).includes("skipped")), step(GREEN_MAIN));

const deploy = pick("deploy");
if (deploy?.checked) click(deploy);
check("deploy off: the job deploy does not run", await until(() => job("deploy").includes("skipped")), job("deploy"));
// The action pages-build builds the site from the site config of the repository, in the job build.
const PAGES_BUILD = "./.shared-actions/.github/actions/pages-build";
check("the job build builds the site with the action pages-build", await until(() => step(PAGES_BUILD) !== ""), $$("#wf-jobs .step").map((li) => li.getAttribute("data-step")).join(", "));

click('[data-event="schedule"]');
check("a scheduled run reads the CI state of the head with green-main", await until(() => step(GREEN_MAIN).includes("runs")), step(GREEN_MAIN));

// The action pages-build: the site config is text that the run reads, so the run decides the step Site check.
select.value = "actions/pages-build/action.yml";
select.dispatchEvent(new Event("change", { bubbles: true }));
check("the site config decides the step Site check of the action pages-build", await until(() => step("Site check").includes("unknown")), step("Site check"));

// A composite action of the template: the explorer shows its steps, and the toggles of its inputs decide them.
select.value = "actions/site-check/action.yml";
select.dispatchEvent(new Event("change", { bubbles: true }));
check("the explorer shows the steps of the composite action site-check", await until(() => step("Site check") !== "" && job("steps") !== ""), $$("#wf-jobs .step").map((li) => li.getAttribute("data-step")).join(", "));
const visual = pick("visual");
if (visual?.checked) click(visual);
check("visual off: the step Site check of the action does not run", await until(() => step("Site check").includes("skipped")), step("Site check"));
const visualOff = pick("visual");
if (visualOff && !visualOff.checked) click(visualOff);
check("visual on: the step Site check of the action runs", await until(() => step("Site check").includes("runs")), step("Site check"));

// The response explorer says first what it is, before a reader meets a chart of another project.
const responseWhat = $("#response-what")?.textContent ?? "";
check("the explorer says first that it is the explorer of site-pages", responseWhat.startsWith("This is the explorer that @mark1russell7/site-pages gives any site."), responseWhat);
check("the explorer links to the live one of packing", $("#response-what a")?.getAttribute("href") === "https://mark1russell7.github.io/packing/explorer/", responseWhat);

// The response explorer: a curve, a surface, panels, and a dimension of one strategy only.
const rx = (selector: string): Element[] => $$(`#response-explorer ${selector}`);
const rxText = (selector: string): string => $(`#response-explorer ${selector}`)?.textContent ?? "";
const rxBox = (key: string): HTMLSelectElement => field(`#response-explorer [data-key="${key}"]`) as HTMLSelectElement;
const rxChoose = (key: string, value: string): void => {
  const box = rxBox(key);
  box.value = value;
  box.dispatchEvent(new Event("change", { bubbles: true }));
};
const rxChip = (text: string): HTMLInputElement | null => (rx(".rx-chip").find((chip) => chip.textContent === text)?.querySelector("input") ?? null) as HTMLInputElement | null;
const rxCells = (): number => rx("rect").filter((cell) => /\brx-h\d\b/.test(cell.getAttribute("class") ?? "")).length;
check("the explorer draws a band and the measured points", await until(() => rx("path.rx-band").length === 1 && rx("circle.rx-dot").length > 0), `${rx("circle.rx-dot").length} points`);
check("the explorer tells the held-out error and the folds", /\b5 folds\b/.test(rxText(".rx-error")), rxText(".rx-error"));
const rxNotes = rx(".rx-note").map((note) => note.textContent ?? "").join(" | ");
check("the explorer stops the band at the range of the fill", /the view stops at the range of the measure, 0 to 1\./.test(rxNotes), rxNotes);
const rxOptions = [...rxBox("x").options];
check("the explorer labels a dimension that does not apply", rxOptions.some((option) => option.disabled && (option.textContent ?? "").includes("only when Strategy is maxrects")), rxOptions.map((option) => option.textContent).join(", "));
rxChoose("y", "spread");
check("the explorer draws a surface over two dimensions", await until(() => rxCells() > 100), `${rxCells()} cells`);
rxChoose("y", "");
rxChoose("facet", "strategy");
check("the explorer draws one panel for each strategy", await until(() => rx("figure.rx-panel").length === 5), `${rx("figure.rx-panel").length} panels`);
rxChoose("facet", "");
rxChoose("series", "strategy");
const rxNames = (): string => rx(".rx-series .rx-key").map((key) => key.textContent).join(", ");
check("the explorer compares the strategies in one chart", await until(() => rx("figure.rx-panel").length === 1 && rx("path.rx-line").length === 5 && rx("path.rx-band").length === 5), `${rx("path.rx-line").length} lines, ${rx("path.rx-band").length} bands`);
check("the legend names each strategy", rx(".rx-series .rx-key").length === 5 && /skyline/.test(rxNames()) && /maxrects/.test(rxNames()), rxNames());
const rxLooks = rx("path.rx-line").map((line) => `${getComputedStyle(line).stroke} ${getComputedStyle(line).strokeDasharray}`);
check("each strategy has its own color and dash", new Set(rxLooks).size === 5 && new Set(rxLooks.map((look) => look.split(") ")[0])).size === 5, rxLooks.join(" | "));
rx(".rx-svg")[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
check("the readout names each strategy at one place", /skyline [\d.,]+ \(/.test(rxText(".rx-readout")) && /maxrects [\d.,]+ \(/.test(rxText(".rx-readout")), rxText(".rx-readout"));
rxChoose("series", "");
check("the explorer goes back to one line", await until(() => rx("path.rx-line").length === 1), rx("path.rx-line").length);
const rxMaxrects = rxChip("maxrects");
if (rxMaxrects !== null) click(rxMaxrects);
check("the strategy maxrects opens its rule", await until(() => rxChip("cp")?.disabled === false), rxChip("cp")?.disabled);
// A held value that does not apply goes in one closed fold, after the values that change the view.
const rxFold = (): HTMLDetailsElement | null => (rxChip("cp")?.closest("details.rx-idle") ?? null) as HTMLDetailsElement | null;
check("the rule of maxrects is outside the fold at maxrects", rxFold() === null, rxFold()?.outerHTML.slice(0, 120));
const rxSkyline = rxChip("skyline");
if (rxSkyline !== null) click(rxSkyline);
check("the strategy skyline closes the rule of maxrects", await until(() => rxChip("cp")?.disabled === true), rxChip("cp")?.disabled);
check("the rule of maxrects is in the closed fold at skyline", rxFold()?.open === false && /^Held values that do not apply \(\d+\)$/.test(rxFold()?.querySelector("summary")?.textContent ?? ""), rxFold()?.querySelector("summary")?.textContent);

const before = document.documentElement.dataset["theme"] ?? "";
click("#theme");
check("the theme button changes the theme", (document.documentElement.dataset["theme"] ?? "") !== before, document.documentElement.dataset["theme"]);
click("#theme");
// The choice of the probe must not stay for the next page of the check, which can have the other theme.
localStorage.removeItem("theme");
delete document.documentElement.dataset["theme"];
