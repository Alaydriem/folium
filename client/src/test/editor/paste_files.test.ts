import { EditorSelection } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PasteHandler } from "../../js/app/editor/PasteHandler";
import { FilePicker } from "../../js/app/files/FilePicker";
import type { Attachment } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

const REPO = FakeApi.REPO_ID;

// Saves an attachment only when the test says so.
class HeldApi extends FakeApi {
    held: (() => void)[] = [];

    override async addAttachment(
        repoId: string,
        notePath: string,
        name: string,
        bytes: Uint8Array,
    ): Promise<Attachment> {
        await new Promise<void>((resolve) => this.held.push(resolve));
        return super.addAttachment(repoId, notePath, name, bytes);
    }
}

function paste(note: OpenNote, ...names: string[]): void {
    const files = names.map((name) => new File([name], name));
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files, getData: () => "" } });
    note.editor.view.contentDOM.dispatchEvent(event);
}

async function held(text: string, failed = vi.fn()) {
    const api = new HeldApi();
    const note = await OpenNote.with(text, { failed }, api);
    const waits = (count: number) => vi.waitFor(() => expect(api.held).toHaveLength(count));
    return { api, note, failed, waits };
}

describe("files pasted in a note", () => {
    afterEach(() => vi.restoreAllMocks());

    it("gives back the exact text with one Undo", async () => {
        const text = "a **bold** word\nlast";
        const note = await OpenNote.with(text);
        note.select(2, 10);
        paste(note, "leaf.png");
        await vi.waitFor(() =>
            expect(note.text()).toContain("![leaf](.attachments/Sample.md/leaf.png)"),
        );
        expect(note.text()).not.toContain("*");

        note.key("z", { ctrlKey: true });

        expect(note.text()).toBe(text);
    });

    it("leaves the marks of the line alone", async () => {
        const note = await OpenNote.with("a **bold\nrun**");
        note.select(5);
        paste(note, "leaf.png");
        await vi.waitFor(() =>
            expect(note.text()).toBe("a **bold\n![leaf](.attachments/Sample.md/leaf.png)\nrun**"),
        );
    });

    it("follows its line when a sync changes the note above it", async () => {
        const { api, note, waits } = await held("one\ntwo\nthree\n");
        note.select(5);
        paste(note, "leaf.png");
        await waits(1);
        api.changeOnDisk(REPO, OpenNote.PATH, "zero, a long new line\none\ntwo\nthree\n");
        await note.editor.changedOnDisk([OpenNote.PATH], "Sync");

        api.held[0]();

        await vi.waitFor(() =>
            expect(note.text()).toBe(
                "zero, a long new line\none\ntwo\n![leaf](.attachments/Sample.md/leaf.png)\nthree\n",
            ),
        );
    });

    it("follows its line when a sync changes the note on both sides of it", async () => {
        const { api, note, waits } = await held("one\ntwo\nthree\n");
        note.select(5);
        paste(note, "a.pdf");
        await waits(1);
        api.changeOnDisk(REPO, OpenNote.PATH, "ONE\nmore\ntwo\nTHREE\n");
        await note.editor.changedOnDisk([OpenNote.PATH], "Sync");

        api.held[0]();

        await vi.waitFor(() =>
            expect(note.text()).toBe(
                "ONE\nmore\nt[a.pdf](.attachments/Sample.md/a.pdf)wo\nTHREE\n",
            ),
        );
    });

    it("does not go to an equal line when the person takes its own line away", async () => {
        const { api, note, waits } = await held("## Notes\none\n## Notes\ntwo\n");
        note.select(20);
        paste(note, "a.pdf");
        await waits(1);
        note.editor.view.dispatch({ changes: { from: 9, to: 26 }, userEvent: "delete" });

        api.held[0]();

        await vi.waitFor(() =>
            expect(note.text()).toBe("## Notes\n[a.pdf](.attachments/Sample.md/a.pdf)"),
        );
    });

    it("leaves the cursor where the person types", async () => {
        const { api, note, waits } = await held("one\ntwo\n");
        note.select(5);
        paste(note, "leaf.png");
        await waits(1);
        note.select(0);
        note.type("so ");

        api.held[0]();

        await vi.waitFor(() =>
            expect(note.text()).toBe("so one\ntwo\n![leaf](.attachments/Sample.md/leaf.png)\n"),
        );
        expect(note.editor.view.state.selection.main.head).toBe(3);
    });

    it("keeps what was typed over the chosen text", async () => {
        const { api, note, waits } = await held("one two three");
        note.select(4, 7);
        paste(note, "a.pdf");
        await waits(1);
        for (const letter of "new") note.type(letter);

        api.held[0]();

        await vi.waitFor(() =>
            expect(note.text()).toBe("one new[a.pdf](.attachments/Sample.md/a.pdf) three"),
        );
    });

    it("keeps the order of two pastes at one place", async () => {
        const { api, note, waits } = await held("one");
        note.select(3);
        paste(note, "a.png");
        paste(note, "b.png");
        await waits(2);
        api.held[0]();
        await vi.waitFor(() => expect(note.text()).toContain("![a](.attachments/Sample.md/a.png)"));

        api.held[1]();

        await vi.waitFor(() =>
            expect(note.text()).toBe(
                "one\n![a](.attachments/Sample.md/a.png)\n![b](.attachments/Sample.md/b.png)",
            ),
        );
        expect(note.editor.view.state.selection.main.head).toBe(note.text().length);
    });

    it("says so when the note was closed before the file was saved", async () => {
        const { api, note, failed, waits } = await held("one");
        paste(note, "leaf.png");
        await waits(1);
        await note.editor.destroy();

        api.held[0]();

        await vi.waitFor(() =>
            expect(failed).toHaveBeenCalledExactlyOnceWith(
                "The file was added, but the note was closed. No link was written.",
            ),
        );
        expect(await note.onDisk()).toBe("one");
        expect((await api.openDocument(REPO, ".attachments/Sample.md/leaf.png")).text).toBe(
            "leaf.png",
        );
    });
});

describe("files from a menu", () => {
    const text = "one two";
    const failed = vi.fn();
    const handler = (note: OpenNote) => PasteHandler.of(note.editor.view.state)!;
    const open = async () => {
        const note = await OpenNote.with(text, { failed });
        note.select(3);
        return note;
    };
    const clipboard = (kinds: Record<string, string>, plain = "") => {
        const item = {
            types: Object.keys(kinds),
            getType: async (type: string) => new Blob([kinds[type]], { type }),
        };
        const read = async () => (Object.keys(kinds).length ? [item] : []);
        vi.stubGlobal("navigator", {
            userAgent: "",
            platform: "",
            clipboard: { read, readText: async () => plain },
        });
    };

    afterEach(() => {
        failed.mockClear();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    // The clipboard answers only when the test says so.
    const slowly = async (kinds: Record<string, string>) => {
        clipboard(kinds);
        const items = await navigator.clipboard.read();
        let answer!: () => void;
        vi.spyOn(navigator.clipboard, "read").mockReturnValue(
            new Promise((done) => (answer = () => done(items))),
        );
        return () => answer();
    };
    const RICH = { "text/html": "<b>x</b>", "text/plain": "x" };
    const chosen = async (content: string, ranges: [number, number][]) => {
        const note = await OpenNote.with(content, { failed });
        const all = ranges.map(([from, to]) => EditorSelection.range(from, to));
        note.editor.view.dispatch({ selection: EditorSelection.create(all) });
        return note;
    };
    const keys = async (note: OpenNote, kinds: Record<string, string>) => {
        const event = new Event("paste", { bubbles: true, cancelable: true });
        const getData = (type: string) => kinds[type] ?? "";
        Object.defineProperty(event, "clipboardData", { value: { files: [], getData } });
        note.editor.view.contentDOM.dispatchEvent(event);
    };
    const menu = async (note: OpenNote, kinds: Record<string, string>) => {
        clipboard(kinds);
        await handler(note).fromClipboard(note.editor.view);
    };
    const ways = [
        { way: "Ctrl+V of rich text", run: keys, kinds: RICH, put: "**x**" },
        { way: "Paste of rich text", run: menu, kinds: RICH, put: "**x**" },
        { way: "Paste of plain text", run: menu, kinds: { "text/plain": "x" }, put: "x" },
    ];
    const places: { content: string; ranges: [number, number][] }[] = [
        {
            content: "- a\n- b",
            ranges: [
                [3, 3],
                [7, 7],
            ],
        },
        {
            content: "- a\n- b\n- c",
            ranges: [
                [3, 3],
                [7, 7],
                [11, 11],
            ],
        },
        {
            content: "one two three four",
            ranges: [
                [4, 7],
                [14, 18],
            ],
        },
    ];

    for (const { way, run, kinds, put } of ways) {
        for (const { content, ranges } of places) {
            it(`${way} goes to each of ${ranges.length} places in ${JSON.stringify(content)}`, async () => {
                const note = await chosen(content, ranges);
                let expected = content;
                for (const [from, to] of [...ranges].reverse()) {
                    expected = expected.slice(0, from) + put + expected.slice(to);
                }

                await run(note, kinds);
                expect(note.text()).toBe(expected);
                expect(note.editor.view.state.selection.ranges).toHaveLength(ranges.length);

                note.key("z", { ctrlKey: true });
                expect(note.text()).toBe(content);
            });
        }
    }

    it("writes one link at the main cursor when there are several", async () => {
        const note = await chosen("one\ntwo", [
            [3, 3],
            [7, 7],
        ]);
        const { main } = note.editor.view.state.selection;
        expect(main.head).toBe(3);

        paste(note, "leaf.png");

        await vi.waitFor(() =>
            expect(note.text()).toBe("one\n![leaf](.attachments/Sample.md/leaf.png)\ntwo"),
        );
    });

    it("leaves the cursor where the person clicked during the read", async () => {
        const note = await open();
        const answer = await slowly({ "text/plain": " and" });

        const pasted = handler(note).fromClipboard(note.editor.view);
        note.select(1);
        answer();
        await pasted;

        expect(note.text()).toBe("one and two");
        expect(note.editor.view.state.selection.main.head).toBe(1);
    });

    it("takes the focus back after the picker, but not from another field", async () => {
        vi.spyOn(FilePicker, "pick").mockResolvedValue([]);
        const note = await open();
        const focus = vi.spyOn(note.editor.view, "focus").mockImplementation(() => {});
        await handler(note).choose(note.editor.view);
        expect(focus).toHaveBeenCalledOnce();

        const field = document.body.appendChild(document.createElement("input"));
        field.focus();
        await handler(note).choose(note.editor.view);
        field.remove();

        expect(focus).toHaveBeenCalledOnce();
    });

    it("goes after what the person typed over the chosen words", async () => {
        let pick!: (files: File[]) => void;
        vi.spyOn(FilePicker, "pick").mockReturnValue(new Promise((done) => (pick = done)));
        const note = await OpenNote.with("an old bed", { failed });
        vi.spyOn(note.editor.view, "focus").mockImplementation(() => {});
        note.select(3, 6);

        const added = handler(note).choose(note.editor.view);
        for (const letter of "new") note.type(letter);
        pick([new File(["x"], "plan.pdf")]);
        await added;

        expect(note.text()).toBe("an new[plan.pdf](.attachments/Sample.md/plan.pdf) bed");
    });

    it("stays on a line that was chosen with its line end", async () => {
        vi.spyOn(FilePicker, "pick").mockResolvedValue([new File(["x"], "plan.pdf")]);
        const note = await OpenNote.with("one\ntwo", { failed });
        vi.spyOn(note.editor.view, "focus").mockImplementation(() => {});
        note.select(0, 4);

        await handler(note).choose(note.editor.view);

        expect(note.text()).toBe("one[plan.pdf](.attachments/Sample.md/plan.pdf)\ntwo");
    });

    it("changes nothing after a cancel", async () => {
        vi.spyOn(FilePicker, "pick").mockResolvedValue([]);
        const note = await open();

        await handler(note).choose(note.editor.view);

        expect(note.text()).toBe(text);
        expect(failed).not.toHaveBeenCalled();
    });

    it("attaches a picture of the clipboard before its rich text", async () => {
        const note = await open();
        clipboard({ "text/html": "<b>leaf</b>", "image/png": "bytes" });

        await handler(note).fromClipboard(note.editor.view);

        expect(note.text()).toBe("one two\n![image](.attachments/Sample.md/image.png)");
    });

    it("makes Markdown of rich text and leaves plain text as it is", async () => {
        const note = await open();
        clipboard({ "text/plain": "big", "text/html": "<p>a <b>big</b> pot</p>" });
        await handler(note).fromClipboard(note.editor.view);
        expect(note.text()).toBe("onea **big** pot two");

        clipboard({ "text/plain": " *so*" });
        await handler(note).fromClipboard(note.editor.view);
        expect(note.text()).toBe("onea **big** pot *so* two");
    });

    it("keeps the chosen words in sight when a sync comes during the read", async () => {
        const note = await OpenNote.with("keep\nold words\n", { failed });
        note.select(5, 14);
        const answer = await slowly({ "image/png": "bytes" });

        const pasted = handler(note).fromClipboard(note.editor.view);
        note.api.changeOnDisk(REPO, OpenNote.PATH, "new\nkeep\nold words\n");
        await note.editor.changedOnDisk([OpenNote.PATH], "Sync");
        answer();
        await pasted;

        expect(note.text()).toBe("new\nkeep\n![image](.attachments/Sample.md/image.png)\n");
    });

    it("still pastes plain text where the full clipboard is refused", async () => {
        const note = await open();
        clipboard({}, " three");
        vi.spyOn(navigator.clipboard, "read").mockRejectedValue(new Error("refused"));

        await handler(note).fromClipboard(note.editor.view);

        expect(note.text()).toBe("one three two");
    });

    it("names the keys when the page cannot read what was copied", async () => {
        const note = await open();
        clipboard({});

        await handler(note).fromClipboard(note.editor.view);

        expect(note.text()).toBe(text);
        expect(failed).toHaveBeenCalledExactlyOnceWith("Use Ctrl+V to paste files.");
    });
});

describe("a folium link that is pasted", () => {
    const link = "folium://notebook/Garden/f/Beds/Tomatoes.md";
    const pasted = async (
        content: string,
        from: number,
        to: number,
        data: Record<string, string>,
    ) => {
        const note = await OpenNote.with(content);
        note.select(from, to);
        const event = new Event("paste", { bubbles: true, cancelable: true });
        const getData = (type: string) => data[type] ?? "";
        Object.defineProperty(event, "clipboardData", { value: { files: [], getData } });
        note.editor.view.contentDOM.dispatchEvent(event);
        return note.text();
    };

    afterEach(() => OpenNote.closeAll());

    it("makes a link of the chosen words", async () => {
        const text = await pasted("see the bed", 8, 11, { "text/plain": link });

        expect(text).toBe(`see the [bed](${link})`);
    });

    it("makes a link of them when rich text comes with it", async () => {
        const text = await pasted("see the bed", 8, 11, {
            "text/plain": link,
            "text/html": `<a href="${link}">Tomatoes</a>`,
        });

        expect(text).toBe(`see the [bed](${link})`);
    });

    it("keeps the address of rich text", async () => {
        const text = await pasted("", 0, 0, {
            "text/plain": "Tomatoes",
            "text/html": `<p>in <a href="${link}">Tomatoes</a></p>`,
        });

        expect(text).toBe(`in [Tomatoes](${link})`);
    });

    it("becomes a link with the name of the file when no words are chosen", async () => {
        const at = async (address: string) => pasted("see ", 4, 4, { "text/plain": address });

        expect(await at(link)).toBe(`see [Tomatoes](${link})`);
        const map = "folium://notebook/My%20Garden/a/Plans/Pond%20map%20%5Bnew%5D.html";
        expect(await at(map)).toBe(`see [Pond map \\[new\\]](${map})`);
        const bare = "folium://notebook/Garden/f/Plan(1.txt";
        expect(await at(bare)).toBe(`see [Plan(1.txt](<${bare}>)`);
    });

    it.each([
        ["in the address of a link", "[bed]()", 6, `[bed](${link})`],
        ["after an open bracket", "<", 1, `<${link}`],
        ["in inline code", "`a b`", 3, `\`a ${link}b\``],
        ["in a block of code", "```\n\n```", 4, `\`\`\`\n${link}\n\`\`\``],
    ])("stays as it is %s", async (_, content, at, text) => {
        expect(await pasted(content, at, at, { "text/plain": link })).toBe(text);
    });

    it("stays as it is when it names no file", async () => {
        const address = "folium://notebook/Garden";

        expect(await pasted("", 0, 0, { "text/plain": address })).toBe(address);
    });

    it("keeps an address with spaces whole", async () => {
        const text = await pasted("", 0, 0, {
            "text/plain": "Tomatoes",
            "text/html": '<a href="folium://notebook/My Garden/f/Tomatoes.md">Tomatoes</a>',
        });

        expect(text).toBe("[Tomatoes](<folium://notebook/My Garden/f/Tomatoes.md>)");
    });
});
