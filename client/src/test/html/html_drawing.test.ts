import { describe, expect, it, vi } from "vitest";
import { HtmlDrawing } from "../../js/app/html/HtmlDrawing";
import type { HtmlDrawingOwner } from "../../js/app/html/HtmlDrawingOwner";
import type { HtmlLink } from "../../js/app/html/HtmlLink";

class Owner implements HtmlDrawingOwner {
    readonly asked: string[] = [];
    readonly followed: HtmlLink[] = [];
    gone: string[] = [];
    fails = false;

    picture(target: string): Promise<string> {
        this.asked.push(target);
        return this.fails ? Promise.reject(new Error("made up")) : Promise.resolve("about:blank");
    }

    missing(raw: string): boolean {
        return this.gone.includes(raw);
    }

    follow(link: HtmlLink): void {
        this.followed.push(link);
    }

    resized(): void {}
}

const draw = (html: string, owner = new Owner()) => HtmlDrawing.draw(html, owner);

// Every name of an element or an attribute in the drawing.
const names = (drawn: Element) => {
    const all = [drawn, ...drawn.querySelectorAll("*")];
    return {
        elements: new Set(all.map((element) => element.localName)),
        attributes: new Set(all.flatMap((element) => element.getAttributeNames())),
    };
};

describe("what never comes through", () => {
    it.each(["script", "style", "iframe", "svg", "form", "object", "textarea", "select", "button"])(
        "leaves no element and no text of %s",
        (tag) => {
            const drawn = draw(`<div>before<${tag}>inside</${tag}>after</div>`)!;

            expect(drawn.textContent).toBe("beforeafter");
            expect(names(drawn).elements).toEqual(new Set(["div"]));
        },
    );

    it("leaves no attribute that is not on the list", () => {
        const drawn = draw(
            '<div onclick="a()" style="position:fixed" class="cm-link" id="app" data-at="1">' +
                '<img src="a.png" onerror="a()" srcset="b.png" alt="A" title="T"></div>',
        )!;

        const box = drawn.querySelector(".cm-html-image")!;
        // The page of the test does not show every property as an attribute.
        const { attributes } = names(drawn);
        attributes.add("draggable");
        expect(attributes).toEqual(new Set(["class", "alt", "draggable", "title"]));
        expect(box.querySelector("img")!.title).toBe("T");
        expect(drawn.querySelector(".cm-link, #app")).toBeNull();
    });

    it.each([
        "javascript:alert(1)",
        " JAVASCRIPT:alert(1)",
        "java&#10;script:alert(1)",
        "&#1;javascript:alert(1)",
        "data:text/html,x",
        "file:///C:/a.md",
        "//host.example/a",
        "\\\\host\\a",
        "/\\host/a",
        "vbscript:a",
        "#install",
        "",
    ])("shows the words of a link to %s as plain words", (href) => {
        const drawn = draw(`<p><a href="${href}">words</a></p>`)!;

        expect(drawn.textContent).toBe("words");
        expect(drawn.querySelector(".cm-link, a")).toBeNull();
    });

    it.each(["data:image/svg+xml,x", "file:///C:/a.png", "//host.example/a.png", "javascript:a"])(
        "shows only the words of a picture at %s",
        (src) => {
            const owner = new Owner();
            const drawn = draw(`<p><img src="${src}" alt="A bed"></p>`, owner)!;

            expect(drawn.textContent).toBe("A bed");
            expect(drawn.querySelector("img")).toBeNull();
            expect(owner.asked).toEqual([]);
        },
    );

    it("keeps the words of a tag that it does not know", () => {
        const drawn = draw("<div><section><marquee>words</marquee></section></div>")!;

        expect(drawn.textContent).toBe("words");
        expect(names(drawn).elements).toEqual(new Set(["div"]));
    });
});

describe("what stays text", () => {
    it.each([
        ["a tag that is not closed", "<details>\n<summary>More</summary>"],
        ["nothing to show", "<div>\n  <p>&nbsp;</p>\n</div>"],
        ["only a script", "<div><script>a</script></div>"],
        ["a very deep block", `${"<div>".repeat(150)}a${"</div>".repeat(150)}`],
    ])("%s", (_name, html) => {
        expect(draw(html)).toBeNull();
    });
});

describe("the blocks of a README", () => {
    it("draws a banner, badges and words in the middle", () => {
        const owner = new Owner();
        const badge = (name: string) =>
            `<img alt="${name}" src="https://a.example/${name}?a=1&labelColor=24483A">`;
        const drawn = draw(
            `<div align="center">\n  <img src=".github/assets/banner.svg" alt="Folium" width="100%">\n` +
                `  <p>${["Windows", "macOS", "Linux", "iOS", "Android"].map(badge).join("\n")}</p>\n` +
                `  <p>\n<strong>Living ideas</strong><br>\nPlain text.</p>\n</div>`,
            owner,
        )!;

        expect(drawn.querySelector("div.cm-html-center")).not.toBeNull();
        expect(drawn.querySelectorAll("p:nth-of-type(1) img")).toHaveLength(5);
        expect(drawn.querySelector("strong")!.textContent).toBe("Living ideas");
        expect(drawn.querySelector("br")).not.toBeNull();
        expect(drawn.querySelector<HTMLElement>(".cm-html-image")!.style.width).toBe("100%");
        expect(owner.asked[0]).toBe("[Folium](<.github/assets/banner.svg>)");
        expect(owner.asked[1]).toBe("https://a.example/Windows?a=1&labelColor=24483A");
    });

    it("draws two pictures side by side with the space between them", () => {
        const drawn = draw(
            '<div align="center"><img src="a.webp" alt="A" width="38%">&nbsp;&nbsp;<img src="b.webp" alt="B" width="38%"></div>',
        )!;

        const widths = [...drawn.querySelectorAll<HTMLElement>(".cm-html-image")].map(
            (box) => box.style.width,
        );
        expect(widths).toEqual(["38%", "38%"]);
        expect(drawn.textContent).toBe("\u00a0\u00a0");
    });

    it("draws a link in small words, with no address in the page", () => {
        const owner = new Owner();
        const drawn = draw(
            '<div><sub>Made by <a href="https://www.example.com">A person</a></sub></div>',
            owner,
        )!;
        const link = drawn.querySelector<HTMLElement>("sub .cm-link")!;

        expect(link.getAttribute("role")).toBe("link");
        expect(drawn.innerHTML).not.toContain("example.com");
        link.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        expect(owner.followed).toMatchObject([
            { raw: "https://www.example.com", label: "A person", web: true },
        ]);
    });
});

describe("the other parts", () => {
    it("gives a link to a file in the form that Rust reads", () => {
        const owner = new Owner();
        owner.gone = ["[gone](<no where.md>)"];
        const drawn = draw(
            '<p><a href="Beds/North bed.md">[north]</a> <a href="no where.md">gone</a></p>',
            owner,
        )!;
        const [found, gone] = drawn.querySelectorAll(".cm-link");

        found.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        expect(owner.followed).toMatchObject([
            { raw: "[ north ](<Beds/North bed.md>)", web: false },
        ]);
        expect(found.classList.contains("cm-link-missing")).toBe(false);
        expect(gone.classList.contains("cm-link-missing")).toBe(true);
    });

    it("shows the one picture of a picture element", () => {
        const owner = new Owner();
        const drawn = draw(
            '<picture><source srcset="dark.png"><img src="light.png" alt="L"></picture>',
            owner,
        )!;

        expect(drawn.querySelectorAll("img")).toHaveLength(1);
        expect(owner.asked).toEqual(["[L](<light.png>)"]);
    });

    it("keeps details open or closed", () => {
        const drawn = draw(
            "<div><details open><summary>A</summary>a</details><details><summary>B</summary>b</details></div>",
        )!;

        const open = [...drawn.querySelectorAll("details")].map((one) => one.hasAttribute("open"));
        expect(open).toEqual([true, false]);
    });

    it("keeps the numbers that make sense, and no other", () => {
        const drawn = draw(
            '<table><tr><td colspan="2" width="90">a</td><td colspan="9999" width="expression(1)">b</td></tr></table>',
        )!;
        const [first, second] = drawn.querySelectorAll("td");

        expect([first.getAttribute("colspan"), first.style.width]).toEqual(["2", "90px"]);
        expect([second.getAttribute("colspan"), second.style.width]).toEqual([null, ""]);
    });

    it.each([
        ["48", "48px"],
        ["48px", "48px"],
        ["100%", "100%"],
        ["101%", ""],
        ["0", ""],
        ["12345", ""],
        ["1e3", ""],
        ["5em", ""],
    ])("reads the width %s as %s", (width, style) => {
        const drawn = draw(`<p><img src="a.png" width="${width}"></p>`)!;
        expect(drawn.querySelector<HTMLElement>(".cm-html-image")!.style.width).toBe(style);
    });

    it("shows only the words of a picture that fails", async () => {
        const owner = new Owner();
        owner.fails = true;
        const drawn = draw(
            '<p><img src="https://a.example/b.svg" alt="Build" width="90"></p>',
            owner,
        )!;

        await vi.waitFor(() => expect(drawn.textContent).toBe("Build"));
        const box = drawn.querySelector<HTMLElement>(".cm-html-image")!;
        expect(box.title).toBe("https://a.example/b.svg");
        expect(box.style.width).toBe("");
        expect(drawn.querySelector("button")).toBeNull();
    });
});
