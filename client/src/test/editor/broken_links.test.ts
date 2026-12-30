import { EditorState, type StateEffect } from "@codemirror/state";
import { waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmbedBlocks } from "../../js/app/editor/EmbedBlocks";
import { NoteMarkdown } from "../../js/app/editor/NoteMarkdown";
import { VersionView } from "../../js/app/editor/VersionView";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";
import { Table } from "./table_page";

afterEach(() => OpenNote.closeAll());

const content = (note: OpenNote) => note.editor.view.contentDOM;
const lines = (note: OpenNote) =>
    [...content(note).querySelectorAll(".cm-line")].map((line) => line.textContent);
const rooms = (note: OpenNote) => content(note).querySelectorAll(".cm-embed");
const missing = (note: OpenNote) =>
    [...content(note).querySelectorAll(".cm-link-missing")].map((found) => found.textContent);

/** A note with the files that are there beside it. */
async function open(text: string, files: string[] = [], api = new FakeApi()): Promise<OpenNote> {
    for (const path of files) api.changeOnDisk(FakeApi.REPO_ID, path, "made up");
    return OpenNote.with(text, {}, api);
}

// Long enough for every answer of the fake to arrive and be drawn.
const settled = () => new Promise((resolve) => setTimeout(resolve, 30));

describe("a page that is gone shows its text", () => {
    it.each(["![[Old map.html]]", "![Old map](Old%20map.html)"])("%s", async (link) => {
        const note = await open(`one\n${link}\ntwo`);
        await waitFor(() => expect(rooms(note)).toHaveLength(0));
        await settled();

        expect(lines(note)).toEqual(["one", link, "two"]);
        expect(content(note).querySelector(".cm-embed-source")).toBeNull();
        expect(document.querySelector(".cm-page")).toBeNull();
        expect(note.text()).toBe(`one\n${link}\ntwo`);
    });
});

describe("a picture that is gone shows its text", () => {
    it.each(["![[gone.png]]", "![Gate](gone.png)"])("%s", async (link) => {
        const note = await open(`${link}\nsee ${link} here`);
        await waitFor(() => expect(content(note).querySelector(".cm-image")).toBeNull());
        await settled();

        expect(lines(note)).toEqual([link, `see ${link} here`]);
        expect(content(note).textContent).not.toContain("Try again");
    });
});

describe("a link that is gone shows its text", () => {
    it.each(["[[Old plan]]", "[[Old plan|the plan]]", "[the plan](Old%20plan.md)"])(
        "%s",
        async (link) => {
            const note = await open(`See ${link} now.`);

            await waitFor(() => expect(missing(note)).toEqual([link]));
            expect(lines(note)).toEqual([`See ${link} now.`]);
        },
    );

    it("still offers the new note on a press of a name", async () => {
        const asked: string[] = [];
        const overlays = {
            confirm: { ask: async (q: { title: string }) => (asked.push(q.title), false) },
        };
        const api = new FakeApi();
        api.changeOnDisk(FakeApi.REPO_ID, "x.md", "");
        const note = await OpenNote.with("See [[Old plan]].", { overlays: overlays as never }, api);
        await waitFor(() => expect(missing(note)).toHaveLength(1));

        content(note)
            .querySelector(".cm-link")!
            .dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));

        await vi.waitFor(() => expect(asked).toEqual(["New note “Old plan”"]));
    });
});

describe("what is never gone", () => {
    it("keeps a web address, a mail address and a heading as links", async () => {
        const note = await open(
            "# Head\n[a](https://a.example/x) [b](mailto:a@b.example) [c](#head) [[#Head]] [d](www.a.example)\nx",
        );
        await settled();

        expect(missing(note)).toEqual([]);
        expect(lines(note)[1]).toBe("a b c #Head d");
    });

    it("keeps the box for a picture from the web", async () => {
        const api = new FakeApi();
        api.loadRemoteImage = () => Promise.reject(new Error("made up"));
        const note = await open("![Far](https://a.example/far.png)", [], api);

        await waitFor(() => expect(content(note).textContent).toContain("Try again"));
    });

    it("keeps the box for a file that is there and cannot be loaded", async () => {
        const api = new FakeApi();
        api.fileUrl = () => Promise.reject(new Error("made up"));
        const note = await open("![Gate](gate.png)", ["gate.png"], api);

        await waitFor(() => expect(content(note).textContent).toContain("Try again"));
    });

    it("draws a picture whose address has spaces between angle brackets", async () => {
        const note = await open("![Gate](<the gate.png>)\nx", ["the gate.png"]);
        await settled();

        expect(content(note).querySelector(".cm-image img")).not.toBeNull();
    });

    it("shows no text while the answer is on its way", async () => {
        const api = new FakeApi();
        api.resolveLink = () => new Promise(() => {});
        const note = await open("![[gone.png]]\n![[Old map.html]]\n[[Old plan]] x", [], api);
        await settled();

        expect(rooms(note)).toHaveLength(2);
        expect(content(note).textContent).not.toContain("![[");
        expect(missing(note)).toEqual([]);
    });
});

describe("a gone embed is only text", () => {
    it("is not selected as a picture, and the arrow goes into its line", async () => {
        const link = "![[gone.png]]";
        const note = await open(`one\n${link}\ntwo`);
        await waitFor(() => expect(lines(note)).toContain(link));

        note.select(4, 4 + link.length);
        expect(note.editor.view.dom.classList.contains("cm-embed-chosen")).toBe(false);

        note.select(0);
        note.key("ArrowDown");
        expect(note.editor.view.state.selection.main).toMatchObject({ from: 4, to: 4 });
    });
});

describe("it comes back with the file", () => {
    const text = "See [[Plan]] x\n![[Map.html]]\n![[gate.png]]";

    it("is drawn when the file appears, and shows as text when it goes away", async () => {
        const note = await open(text);
        await waitFor(() => expect(missing(note)).toEqual(["[[Plan]]"]));
        expect(rooms(note)).toHaveLength(0);
        const changed = () => note.editor.changedOnDisk(["Map.html"], "Outside");

        for (const path of ["Map.html", "gate.png", "Plan.md"]) {
            note.api.changeOnDisk(FakeApi.REPO_ID, path, "made up");
        }
        await changed();

        await waitFor(() => expect(rooms(note)).toHaveLength(2));
        await waitFor(() => expect(missing(note)).toEqual([]));
        await waitFor(() => expect(document.querySelectorAll(".cm-page")).toHaveLength(1));
        expect(content(note).textContent).not.toContain("![[");

        for (const path of ["Map.html", "gate.png", "Plan.md"]) {
            await note.api.deleteEntry(FakeApi.REPO_ID, path);
        }
        await changed();

        await waitFor(() => expect(rooms(note)).toHaveLength(0));
        await waitFor(() => expect(missing(note)).toEqual(["[[Plan]]"]));
        expect(lines(note).slice(1, 3)).toEqual(["![[Map.html]]", "![[gate.png]]"]);
        expect(document.querySelector(".cm-page")).toBeNull();
        expect(note.text()).toBe(text);
    });

    it("keeps the text while it asks again, so that nothing jumps", async () => {
        const note = await open(text);
        await waitFor(() => expect(rooms(note)).toHaveLength(0));
        await settled();
        note.api.resolveLink = () => new Promise(() => {});

        await note.editor.changedOnDisk([], "Outside");

        expect(rooms(note)).toHaveLength(0);
        expect(lines(note)[1]).toBe("![[Map.html]]");
    });
});

describe("a picture with a title in single quotes", () => {
    it("is drawn when its file is there", async () => {
        const api = new FakeApi();
        // The real rules read the address up to the title.
        const resolve = api.resolveLink.bind(api);
        api.resolveLink = (repo, raw, from) =>
            resolve(repo, raw.replace(/ '[^']*'(?=\))/, ""), from);
        const note = await open("![Gate](gate.png 'The gate')\nx", ["gate.png"], api);
        await settled();

        expect(content(note).querySelector(".cm-image img")).not.toBeNull();
    });
});

describe("a title with a colon", () => {
    it("is no address of the web", async () => {
        const link = '[a](gone.md "Beds: north")';
        const note = await open(`See ${link} now.`);

        await waitFor(() => expect(missing(note)).toEqual([link]));
    });
});

describe("a selected embed whose file goes away and comes back", () => {
    it("loses the chosen look and takes it again", async () => {
        const link = "![[gate.png]]";
        const note = await open(`${link}\nx`, ["gate.png"]);
        const chosen = () => note.editor.view.dom.classList.contains("cm-embed-chosen");
        await settled();
        note.select(0, link.length);
        expect(chosen()).toBe(true);

        await note.api.deleteEntry(FakeApi.REPO_ID, "gate.png");
        await note.editor.changedOnDisk([], "Outside");
        await waitFor(() => expect(chosen()).toBe(false));

        note.api.changeOnDisk(FakeApi.REPO_ID, "gate.png", "made up");
        await note.editor.changedOnDisk([], "Outside");
        await waitFor(() => expect(chosen()).toBe(true));
    });
});

describe("answers about links", () => {
    const reads = (spy: { mock: { calls: unknown[][] } }) =>
        spy.mock.calls.filter(([spec]) =>
            [(spec as { effects?: unknown }).effects]
                .flat()
                .some((effect) => (effect as StateEffect<unknown>)?.is?.(EmbedBlocks.answered)),
        ).length;

    it("reads the note again only when a file is gone or back", async () => {
        const note = await open("![[gate.png]]\n[[Plan]] x", ["gate.png", "Plan.md"]);
        const spy = vi.spyOn(note.editor.view, "dispatch");
        await settled();
        await note.editor.changedOnDisk([], "Outside");
        await settled();
        expect(reads(spy)).toBe(0);
        expect(rooms(note)).toHaveLength(1);

        await note.api.deleteEntry(FakeApi.REPO_ID, "gate.png");
        await note.editor.changedOnDisk([], "Outside");

        await waitFor(() => expect(rooms(note)).toHaveLength(0));
        expect(reads(spy)).toBe(1);
    });
});

describe("a live page", () => {
    it("keeps its frame when another file changes", async () => {
        const note = await open("![[Map.html]]\n![[gone.png]]", ["Map.html"]);
        await waitFor(() => expect(document.querySelector(".cm-page")?.firstChild).toBeTruthy());
        const frame = document.querySelector(".cm-page");

        note.api.changeOnDisk(FakeApi.REPO_ID, "other.md", "made up");
        await note.editor.changedOnDisk(["other.md"], "Outside");
        await settled();

        expect([...document.querySelectorAll(".cm-page")]).toEqual([frame]);
    });
});

describe("a press on a gone Markdown link", () => {
    it("is left to the text", async () => {
        const note = await open("See [the plan](gone.md) now.");
        await waitFor(() => expect(missing(note)).toHaveLength(1));
        const target = content(note).querySelector(".cm-link-missing")!;

        expect(target.closest(".cm-link")).toBeNull();
    });
});

describe("a missing link in the words of an old version", () => {
    it.each([
        ["Added", "var(--color-leaf)"],
        ["Removed", "var(--color-clay)"],
    ] as const)("keeps the look of %s words", async (change, color) => {
        const parent = document.body.appendChild(document.createElement("div"));
        const view = new VersionView(parent, new FakeApi(), FakeApi.REPO_ID, "Sample.md", [
            { change, text: "[[Old plan]]" },
        ]);
        const link = () => parent.querySelector(".cm-link-missing")!;
        await waitFor(() => expect(link()).not.toBeNull());

        // The page of the test applies no style sheet of the editor, so the rule is read.
        const rules = [...document.querySelectorAll("style")].map((sheet) => sheet.textContent);
        const word = change.toLowerCase();
        expect(rules.join("")).toMatch(
            new RegExp(
                `\\.cm-version-${word} \\.cm-link-missing \\{[^}]*color: ${color.replace(/[()]/g, "\\$&")}`,
            ),
        );
        view.destroy();
    });
});

describe("a link in HTML code is only text", () => {
    const looks = (note: OpenNote) => content(note).querySelectorAll(".cm-link, .cm-link-missing");

    it.each([
        "<code>[a](gone.md)</code>",
        "<code>[[Old plan]]</code>",
        "<pre>\n[a](gone.md)\n[[Old plan]]\n</pre>",
        'See <CODE class="x">[a](gone.md) [[Plan]]</CODE>',
        "<code>\n\n[a](gone.md) [[Plan]] https://a.example\n\n</code>",
    ])("%j", async (text) => {
        const note = await open(`${text}\nx`, ["Plan.md"]);
        await settled();

        expect(looks(note)).toHaveLength(0);
        expect(content(note).textContent).toContain(text.includes("gone") ? "gone.md" : "[[");
    });

    it.each(["<code>\n![[gate.png]]\n</code>", "<code>![Gate](gate.png)</code>"])(
        "draws no picture for %j",
        async (text) => {
            const note = await open(`${text}\nx`, ["gate.png"]);
            await settled();

            expect(content(note).querySelector(".cm-image")).toBeNull();
        },
    );

    it.each(["<pre>\n\n[[Old plan]]", "<code>\n[[Old plan]]"])(
        "stays text to the end of a block with no end tag, %j",
        async (text) => {
            const note = await open(`${text}\nx`);
            await settled();

            expect(looks(note)).toHaveLength(0);
        },
    );

    it("is no code after a tag that is written as text", async () => {
        const note = await open(
            "```\n<pre>\n```\n\n\\<code> [a](gone.md)\n\nwords <code> [b](gone.md)\nx",
        );

        await waitFor(() => expect(missing(note)).toEqual(["[a](gone.md)", "[b](gone.md)"]));
    });

    it("is a link again after the end of the code, and in a tag with a longer name", async () => {
        const note = await open(
            "<code>x</code> [a](gone.md)\n\n<codex>[[Old plan]]</codex>\n\n`<code>` [b](gone.md)\nx",
        );

        await waitFor(() =>
            expect(missing(note)).toEqual(["[a](gone.md)", "[[Old plan]]", "[b](gone.md)"]),
        );
    });
});

describe("a tag in code far down in a long note", () => {
    it("is no HTML code, also before the note is read to its end", () => {
        const text = `${"Water the beds.\n\n".repeat(600)}\`\`\`\n<pre>\n\`\`\`\n\n![[gate.png]]\n`;
        const state = EditorState.create({ doc: text, extensions: NoteMarkdown.extension() });

        expect(EmbedBlocks.inCode(state, text.indexOf("![["))).toBe(false);
    });
});

describe("a link in a table to a file that is gone", () => {
    const TEXT =
        "Beds\n\n| a | b |\n| - | - |\n| [[Old plan\\|the plan]] | [[Plan]] |\n| [gate](gone.png) | [w](https://a.example) |\n\nEnd";

    const table = async (text = TEXT) => {
        const api = new FakeApi();
        api.changeOnDisk(FakeApi.REPO_ID, "Plan.md", "made up");
        return Table.with(text, {}, api);
    };
    const dashed = (at: Element) =>
        [...at.querySelectorAll(".cm-link-missing")].map((found) => found.textContent);

    it("is dashed and keeps its label, and is drawn anew with the file", async () => {
        const shown = await table();
        const { dom, note } = shown;
        const text = shown.text();
        await waitFor(() => expect(dashed(dom)).toEqual(["the plan", "gate"]));
        expect(dom.textContent).not.toContain("[[");

        note.api.changeOnDisk(FakeApi.REPO_ID, "Old plan.md", "made up");
        await note.editor.changedOnDisk([], "Outside");
        await waitFor(() => expect(dashed(dom)).toEqual(["gate"]));

        await note.api.deleteEntry(FakeApi.REPO_ID, "Plan.md");
        await note.editor.changedOnDisk([], "Outside");
        await waitFor(() => expect(dashed(dom)).toEqual(["Plan", "gate"]));
        expect(note.text()).toBe(text);
    });

    it("leaves a cell that is typed in, and its cursor", async () => {
        const open = await table();
        await waitFor(() => expect(dashed(open.dom)).toHaveLength(2));
        open.click(1, 1);
        const field = open.field!;
        field.setSelectionRange(2, 2);
        field.focus();

        open.note.api.changeOnDisk(FakeApi.REPO_ID, "Old plan.md", "made up");
        await open.note.editor.changedOnDisk([], "Outside");
        await waitFor(() => expect(dashed(open.dom)).toEqual(["gate"]));

        expect(open.field).toBe(field);
        expect(document.activeElement).toBe(field);
        expect(field.selectionStart).toBe(2);
        expect(open.at()).toEqual([1, 1]);
    });

    it("reads an address with parentheses as a whole", async () => {
        const api = new FakeApi();
        for (const path of ["Soil_(old).md", "Soil (new).md"]) {
            api.changeOnDisk(FakeApi.REPO_ID, path, "made up");
        }
        const shown = await Table.with(
            "Beds\n\n| a | b |\n| - | - |\n| [old](Soil_(old).md) | [new](<Soil (new).md>) |\n| [gone](Gone_(x).md) | y |",
            {},
            api,
        );
        await waitFor(() => expect(dashed(shown.dom)).toEqual(["gone"]));
        await settled();

        expect(dashed(shown.dom)).toEqual(["gone"]);
        expect(shown.cell(1, 0).textContent).toBe("old");
        expect(shown.cell(1, 1).textContent).toBe("new");
        expect(shown.cell(2, 0).textContent).toBe("gone");
    });

    it("is dashed also where the table is not a block", async () => {
        const note = await open("- x\n\n  | a |\n  | - |\n  | [[Old plan]] |\n");

        await waitFor(() => expect(dashed(content(note))).toEqual(["Old plan"]));
        note.api.changeOnDisk(FakeApi.REPO_ID, "Old plan.md", "made up");
        await note.editor.changedOnDisk([], "Outside");
        await waitFor(() => expect(dashed(content(note))).toEqual([]));
    });
});
