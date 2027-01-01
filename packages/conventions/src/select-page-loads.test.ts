import { describe, expect, it } from "vitest";
import { pageLoads } from "./select-tests.ts";

describe("pageLoads", () => {
  it("reads each form of an import", () => {
    for (const line of ["import './app.js'", 'import"./app.js"', "import('./app.js')", 'import ( "./app.js" )']) {
      expect(pageLoads(`<script type="module">${line}</script>`, "site/index.html", "site/app.js"), line).toBe(true);
      expect(pageLoads(`<script type="module">${line}</script>`, "site/index.html", "site/other.js"), line).toBe(false);
    }
  });

  it("reads a long run of spaces after an import in linear time", () => {
    const before = performance.now();
    expect(pageLoads(`import${" ".repeat(200_000)}`, "site/index.html", "site/app.js")).toBe(false);
    // A pattern with two adjacent runs of spaces needs more than 10 seconds for this text
    expect(performance.now() - before).toBeLessThan(2000);
  });
});
