import { describe, expect, it } from "vitest";
import { HtmlTag } from "../../js/app/html/HtmlTag";

describe("one tag of a note", () => {
    it.each([
        "<looking at the camera>",
        "<a long pause>",
        "<center stage>",
        "<b roll>",
        "<p>".slice(0, 2),
        "< p>",
        "<section>",
        "<div hidden>",
        "<p align=>",
        '<p align="center"',
    ])("reads %s as words", (text) => {
        expect(HtmlTag.at(text, 0)).toBeNull();
    });

    it.each([
        ['<p align="center">', "p", { align: "center" }],
        ["<br/>", "br", {}],
        ["<BR />", "br", {}],
        ["<details open>", "details", { open: "" }],
        ["<td align=right colspan='2'>", "td", { align: "right", colspan: "2" }],
        ['<img alt="a > b" src="x.png">', "img", { alt: "a > b", src: "x.png" }],
        ['<a href="a.md?x=1&amp;y=2">', "a", { href: "a.md?x=1&y=2" }],
        ['<a\n  href="a.md"\n>', "a", { href: "a.md" }],
    ])("reads %s as a tag", (text, name, attributes) => {
        const tag = HtmlTag.at(`x ${text} y`, 2);

        expect(tag).toMatchObject({ name, closes: false, from: 2, to: 2 + text.length });
        expect(Object.fromEntries(tag!.attributes)).toEqual(attributes);
    });

    it("reads the end of an element", () => {
        expect(HtmlTag.at("</div >", 0)).toMatchObject({ name: "div", closes: true });
        expect(HtmlTag.at('</div align="left">', 0)).toBeNull();
    });

    it.each([
        ["<div><p>a<br>b</p><hr></div>", true],
        ["<div><!-- </div> --></div>", true],
        ["<div><script>'<p>'</script></div>", true],
        ["<p>a < b and <looking away></p>", true],
        ["<details>", false],
        ["<div><p>a</div>", false],
        ["a</div>", false],
        ["<div><script>a</div>", false],
        ["<div><!-- a</div>", false],
    ])("says whether all of %s is closed", (text, closed) => {
        expect(HtmlTag.allClosed(text)).toBe(closed);
    });

    it("is fast on a long line that is almost a tag", () => {
        const start = performance.now();
        HtmlTag.at(`<a${" b".repeat(20000)}`, 0);
        HtmlTag.at(`<a${" ".repeat(20000)}`, 0);
        HtmlTag.allClosed('<a b="'.repeat(2000));
        expect(performance.now() - start).toBeLessThan(1000);
    });
});
