import { describe, expect, it } from "vitest";
import { bareErrorFinds, SHARED_VIEW_CALLS, showsBareError } from "./bare-error-text.ts";

// The probe reads a skeleton, so a literal in these texts has no text that looks like code.
const finds = (skeleton: string) => bareErrorFinds(skeleton).map((find) => [find.handler, find.name]);

describe("the probe of bare error text", () => {
  it("finds a catch block and a .catch callback that write the message of the error to the page", () => {
    expect(finds('try { go(); } catch (e) { box.textContent = "Failed: " + e.message; }')).toEqual([["catch", "e"]]);
    expect(finds("load().catch((error) => { note.textContent = `Not read: ${error}`; });")).toEqual([[".catch", "error"]]);
    expect(finds("load().catch(err => box.append(String(err)));")).toEqual([[".catch", "err"]]);
    expect(finds('try { go(); } catch (error: unknown) { hint(" " + errText(error), "x"); }')).toEqual([["catch", "error"]]);
    expect(finds("try { go(); } catch (e) { note = `Project not read: ${messageOf(e)}`; render(); }")).toEqual([["catch", "e"]]);
    expect(finds("try { go(); } catch (e) { box.replaceChildren(h(\"p\", {}, problemOf(e))); }")).toEqual([["catch", "e"]]);
  });

  it("does not count a handler that uses the shared error view, that writes no text of the error, or that writes nothing", () => {
    expect(finds('try { go(); } catch (e) { box.replaceChildren(errorPanel(e, { summary: "x" })); }')).toEqual([]);
    expect(finds('try { go(); } catch (e) { showError(out, e, { summary: errText(e) }); }')).toEqual([]);
    expect(finds('try { go(); } catch (e) { kit.showError(out, e, { summary: `Not read: ${e.message}` }); }')).toEqual([]);
    expect(finds('const failed = (e, summary) => showError(out, e, { summary });\ntry { go(); } catch (e) { failed(e, "The list did not load."); }')).toEqual([]);
    expect(finds("try { go(); } catch (e) { box.textContent = 'The read failed.'; }")).toEqual([]);
    expect(finds("try { go(); } catch (e) { log.warn(e.message); return null; }")).toEqual([]);
    expect(finds("try { go(); } catch (e) { if (e.code === 'x') throw e; }")).toEqual([]);
    expect(finds("p.then(ok).catch(() => null);")).toEqual([]);
    expect(finds("try { go(); } catch (e) { throw new Error(`the read of ${id} failed: ${e.message}`); }")).toEqual([]);
    expect(finds("try { go(); } catch (e) { if (!/formats|unrecognized/i.test(errText(e))) throw e; return call({}); }")).toEqual([]);
    expect(finds("try { go(); } catch (e) { void showFault(line, e, { summary: 'x', words: e.message }); }")).toEqual([]);
    expect(finds("try { go(); } catch (e) { showError(document.getElementById('x'), e, { summary: String(e) }); }")).toEqual([]);
  });

  it("counts a call of a local showError that gets the text of the error, and not the error", () => {
    expect(finds("try { go(); } catch (e) { showError(box, e.message); }")).toEqual([["catch", "e"]]);
    expect(finds("try { go(); } catch (e) { showError(String(e)); }")).toEqual([["catch", "e"]]);
  });

  it("counts each handler one time, also with two writes, and finds nested handlers apart", () => {
    expect(finds("try { a(); } catch (e) { x.textContent = e.message; y.title = e.message; }")).toHaveLength(1);
    expect(finds("try { a(); } catch (e) { try { b(); } catch (f) { y.textContent = f.message; } x.textContent = e.message; }")).toEqual([
      ["catch", "e"],
      ["catch", "f"],
    ]);
  });

  it("finds no bare error text in a handler that calls a function of the error view, whatever else it writes", () => {
    for (const call of SHARED_VIEW_CALLS) for (const read of ["e.message", "String(e)", "`${e}`"]) for (const write of ["box.textContent = ", "box.append(", "toast("]) {
      const close = write.endsWith("(") ? ")" : "";
      expect(showsBareError(`{ ${write}${read}${close}; ${call}(e); }`, "e")).toBe(false);
      expect(showsBareError(`{ ${write}${read}${close}; }`, "e")).toBe(true);
    }
  });

  it("takes the names of the error view of the site", () => {
    const code = "try { go(); } catch (e) { box.append(ErrorCard(e, e.message)); }";
    expect(bareErrorFinds(code)).toHaveLength(1);
    expect(bareErrorFinds(code, ["ErrorCard"])).toEqual([]);
  });

  it("reads each order of three pieces of code with no throw, and each find is in the text", () => {
    const pieces = ["catch (e) {", "}", ".catch(", ")", "(e) =>", "e.message", "`${", "box.append(", ";"];
    for (const a of pieces) for (const b of pieces) for (const c of pieces) {
      const text = [a, b, c, a].join(" ");
      for (const find of bareErrorFinds(text)) expect(find.offset).toBeLessThan(text.length);
    }
  });

  it("reads the name of the error as a text, not as a pattern", () => {
    expect(showsBareError("{ note.textContent = $e.message; }", "$e")).toBe(true);
    expect(showsBareError("{ note.textContent = fail.message; }", "f..l")).toBe(false);
    expect(showsBareError("{ note.textContent = d.message; }", "\\w")).toBe(false);
  });
});
