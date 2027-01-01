import { describe, expect, it } from "vitest";
import { attributesOf, pageTags } from "./page-tags.ts";

const names = (html: string, ...wanted: string[]) => pageTags(html, wanted).map((tag) => tag.attributes.trim());

describe("the elements of a page", () => {
  it("gives the place, the attributes and the body of a raw element", () => {
    const html = '<p>x</p><SCRIPT type="module">a < b; "</p>"</Script ><p>';
    const [tag, ...rest] = pageTags(html, ["script"]);
    expect(rest).toEqual([]);
    expect(tag).toMatchObject({ name: "script", text: 'a < b; "</p>"' });
    expect(html.slice(tag?.start, tag?.end)).toBe('<SCRIPT type="module">a < b; "</p>"</Script >');
  });

  it("does not find an element in a comment, in a quoted value or in the body of a raw element", () => {
    expect(names('<!-- <link a> --><p title="<link b>"><script>"<link c>"</script><textarea><link d></textarea><link e>', "link")).toEqual(["e"]);
  });

  it("does not end a tag at a > in a quoted value, and does not take an apostrophe inside a name as a quote", () => {
    expect(names('<link title="a > b" href="/x"><link href=/it\'s><link z>', "link")).toEqual(['title="a > b" href="/x"', "href=/it's", "z"]);
  });

  it("does not take a longer name as the name, or as the end of a raw element", () => {
    expect(names("<links a><link-x b><link c>", "link")).toEqual(["c"]);
    expect(pageTags("<script>a</scripts>b</script>", ["script"])[0]?.text).toBe("a</scripts>b");
  });

  it("gives no element with no end", () => {
    for (const html of ["<link", '<link href="', "<script>x", "<script>x</script", "<!-- <link a>", "<", "a < b"]) expect(pageTags(html, ["link", "script"]), html).toEqual([]);
  });

  it("reads a page with many open tags in a time that grows with its length", () => {
    for (const part of ["<script", "<!--", "</script", "<link href='"]) expect(pageTags(`<script>${part.repeat(20_000)}`, ["link"])).toEqual([]);
  }, 5_000);
});

describe("the attributes of a tag", () => {
  it("reads each form of a value, and the first one of a name wins", () => {
    expect([...attributesOf(" A=\"1\" b='2' c=3 d e = \"5\" a=6 /")]).toEqual([["a", "1"], ["b", "2"], ["c", "3"], ["d", ""], ["e", "5"]]);
  });
});
