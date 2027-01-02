import { afterEach, describe, expect, it, vi } from "vitest";
import { HtmlInline } from "../../js/app/html/HtmlInline";
import { LinkAt } from "../../js/app/editor/LinkAt";
import type { EditorHost } from "../../js/app/editor/EditorHost";
import { Table } from "../editor/table_page";
import { OpenNote } from "../editor/open";
import { FakeApi } from "../fake_api";

const content = (note: OpenNote) => note.editor.view.contentDOM;
const shown = (note: OpenNote) => content(note).querySelector(".cm-line")!.textContent;
const line = (text: string, api?: FakeApi) => OpenNote.with(`${text}\n\nend`, {}, api);

const withFiles = (...paths: string[]) => {
    const api = new FakeApi();
    for (const path of paths) api.changeOnDisk(FakeApi.REPO_ID, path, "x");
    return api;
};

const listener = () => {
    const opened: string[] = [];
    const host: EditorHost = {
        openNote: (path) => opened.push(path),
        openFile: (path) => opened.push(path),
        openWeb: (address) => opened.push(address),
    };
    return { opened, host };
};

afterEach(() => OpenNote.closeAll());

describe("tags in a sentence", () => {
    it.each([
        ["Press <kbd>Ctrl</kbd> now", "Press Ctrl now", ".cm-kbd", "Ctrl"],
        ["H<sub>2</sub>O", "H2O", ".cm-sub", "2"],
        ["m<sup>2</sup>", "m2", ".cm-sup", "2"],
        ["a <b>big</b> bed", "a big bed", ".cm-strong", "big"],
        ["an <em>old</em> bed", "an old bed", ".cm-em", "old"],
        ["a <s>wet</s> bed", "a wet bed", ".cm-strike", "wet"],
        ["<span>plain</span> bed", "plain bed", ".cm-line", "plain bed"],
        ["a <b><i>big</i></b> bed", "a big bed", ".cm-strong .cm-em, .cm-em .cm-strong", "big"],
    ])("draws %s", async (text, words, selector, part) => {
        const note = await line(text);

        expect(shown(note)).toBe(words);
        expect(content(note).querySelector(selector)!.textContent).toBe(part);
        expect(note.text()).toBe(`${text}\n\nend`);
    });

    it("shows the tags while the caret is in the element", async () => {
        const text = "Press <kbd>Ctrl</kbd> now";
        const note = await line(text);
        note.focus();
        note.select(text.indexOf("Ctrl") + 1);
        expect(shown(note)).toBe(text);
        note.select(0);
        expect(shown(note)).toBe("Press Ctrl now");
    });

    it("breaks the line at a br", async () => {
        const note = await line("one<br>two");

        expect(shown(note)).toBe("onetwo");
        expect(content(note).querySelector(".cm-line br")).not.toBeNull();
    });

    it("shows a picture with its width", async () => {
        const note = await line('A <img src="a.png" width="48"> bed', withFiles("a.png"));

        const box = content(note).querySelector<HTMLElement>(".cm-line .cm-html-image")!;
        expect(box.style.width).toBe("48px");
        await vi.waitFor(() => expect(box.querySelector("img")!.src).not.toBe(""));
    });

    it("opens a link with a click, and knows it in the menu", async () => {
        const { opened, host } = listener();
        const text = 'See <a href="Beds.md">the <b>beds</b></a> now';
        const note = await OpenNote.with(text, { host }, withFiles("Beds.md"));
        const link = content(note).querySelector(".cm-link")!;
        link.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));

        await vi.waitFor(() => expect(opened).toEqual(["Beds.md"]));
        expect(LinkAt.find(note.editor.view.state, text.indexOf("beds</b>"))).toMatchObject({
            raw: "[the beds](<Beds.md>)",
            label: "the beds",
            from: 4,
            to: text.length - 4,
        });
    });

    it("shows the words of a link that is not safe as plain words", async () => {
        const note = await line('a <a href="javascript:x">word</a> b');

        expect(shown(note)).toBe("a word b");
        expect(content(note).querySelector(".cm-link")).toBeNull();
    });

    it.each([
        "a < b and c > d",
        "go <b roll> now",
        "an open <b> tag",
        "an end </b> tag",
        "`<b>code</b>`",
        "<sighs> well",
        "a <div>block</div>",
    ])("keeps %s as it is written", async (text) => {
        const note = await line(text);

        expect(shown(note)).toBe(text.replaceAll("`", ""));
    });

    it("mutes only what is no element", async () => {
        const note = await line("<sighs> a <b>big</b> bed");
        const muted = [...content(note).querySelectorAll(".cm-stage")];

        expect(muted.map((part) => part.textContent)).toEqual(["<sighs>"]);
    });
});

describe("a line that is made to be slow", () => {
    it.each([
        ["pairs", "<b>a</b>".repeat(40_000)],
        ["starts with no end", "<b>".repeat(80_000)],
        ["line breaks", "<br>".repeat(60_000)],
    ])("stays text when it is very long: %s", (_name, text) => {
        const start = performance.now();
        const found = HtmlInline.find(text, () => false);

        expect(found).toEqual([]);
        expect(performance.now() - start).toBeLessThan(200);
    });

    it("is drawn when it is a long paragraph", () => {
        const text = `${"Water the beds. ".repeat(1000)}<b>Now</b>`;

        expect(HtmlInline.find(text, () => false)).toHaveLength(1);
    });
});

describe("tags in a cell", () => {
    const table = (cell: string) => `| Plant | Bed |\n| --- | --- |\n| ${cell} | North |`;

    it.each([
        ["<kbd>Ctrl</kbd> or **<kbd>A</kbd>**", "Ctrl or A", ".cm-strong .cm-kbd", "A"],
        ["one<br>two", "onetwo", ".cm-cell-text", "onetwo"],
        ["`<b>x</b>` <b>y</b>", "<b>x</b> y", ".cm-strong", "y"],
        ["<b>*a* and `b`</b>", "a and b", ".cm-strong .cm-inline-code", "b"],
        ["a <b roll>", "a <b roll>", ".cm-cell-text", "a <b roll>"],
        ["**bold** and *thin*", "bold and thin", ".cm-em", "thin"],
    ])("draws %s", async (cell, words, selector, part) => {
        const page = await Table.with(table(cell));

        expect(page.cell(1, 0).textContent).toBe(words);
        expect(page.cell(1, 0).querySelector(selector)!.textContent).toBe(part);
    });

    it("shows a picture", async () => {
        const page = await Table.with(
            table('<img src="a.png" width="20">'),
            {},
            withFiles("a.png"),
        );

        const box = page.cell(1, 0).querySelector<HTMLElement>(".cm-html-image")!;
        expect(box.style.width).toBe("20px");
    });

    it("opens a link with a click", async () => {
        const { opened, host } = listener();
        const page = await Table.with(
            table('see <a href="Beds.md">beds</a>'),
            { host },
            withFiles("Beds.md"),
        );
        page.press(page.cell(1, 0).querySelector(".cm-link")!);

        await vi.waitFor(() => expect(opened).toEqual(["Beds.md"]));
        expect(page.field).toBeNull();
    });

    it("shows the source in the open cell", async () => {
        const page = await Table.with(table("<kbd>Ctrl</kbd>"));
        page.click(1, 0);

        expect(page.field!.value).toBe("<kbd>Ctrl</kbd>");
    });
});
