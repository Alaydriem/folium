import { undo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CopyRange } from "../../js/app/editor/CopyRange";
import { OpenNote } from "./open";

// The `~` signs of the text that are no mark and no code, and so would show by mistake.
function strays(note: OpenNote): number {
    const { state } = note.editor.view;
    let marks = 0;
    ensureSyntaxTree(state, state.doc.length, 1e9)!.iterate({
        enter: ({ name, from, to }) => {
            if (name === "StrikethroughMark") marks += to - from;
            if (name === "CodeBlock") marks += state.sliceDoc(from, to).split("~").length - 1;
        },
    });
    return [...state.doc.toString()].filter((sign) => sign === "~").length - marks;
}

describe("hidden strikethrough marks", () => {
    afterEach(() => vi.restoreAllMocks());

    it("do not show with the cursor inside", async () => {
        const note = await OpenNote.with("a ~~bold~~ end");
        note.focus();
        note.select(6);
        expect(note.editor.view.contentDOM.textContent).toBe("a bold end");
    });

    it("show at the cursor when the person wants to see marks", async () => {
        const note = await OpenNote.with("a ~~bold~~ end", { showMarks: true });
        note.focus();
        note.select(6);
        expect(note.editor.view.contentDOM.textContent).toBe("a ~~bold~~ end");
    });

    it("are stepped over by the arrows", async () => {
        const note = await OpenNote.with("a ~~b~~ c");
        const head = () => note.editor.view.state.selection.main.head;
        note.select(2);
        note.key("ArrowRight");
        expect(head()).toBe(5);
        note.key("ArrowRight");
        expect(head()).toBe(8);
        note.key("ArrowLeft");
        note.key("ArrowLeft");
        expect(head()).toBe(4);
    });

    it("stay a pair when a letter goes, and go with the last one", async () => {
        const note = await OpenNote.with("a ~~bc~~ d");
        note.select(8);
        note.key("Backspace");
        expect(note.text()).toBe("a ~~b~~ d");
        note.key("Backspace");
        expect(note.text()).toBe("a  d");
    });

    it("go along in a copy of a part", async () => {
        const note = await OpenNote.with("a ~~one two~~ b");
        expect(CopyRange.of(note.editor.view.state, 4, 7).text).toBe("~~one~~");
    });

    it("close and open again at a new line", async () => {
        const note = await OpenNote.with("~~one two~~");
        note.select(5);
        note.type("\n");
        expect(note.text()).toBe("~~one~~\n ~~two~~");
    });

    it("stay in the text when a fence that is pasted above makes it code", async () => {
        const note = await OpenNote.with("one\n**two** and ~~three~~\n");
        note.select(4);
        note.type("```\n");
        expect(note.text()).toBe("one\n```\n**two** and ~~three~~\n");
    });

    it.each([
        ["**Mint** needs ~~water~~", 4],
        ["- *Mint* and `Basil`", 5],
    ])("stay when Tab makes code of %s, and come back", async (text, at) => {
        const note = await OpenNote.with(text);
        note.select(at);
        note.key("Tab");
        note.key("Tab");
        expect(note.text()).toBe(`    ${text}`);
        note.key("Tab", { shiftKey: true });
        note.key("Tab", { shiftKey: true });
        expect(note.text()).toBe(text);
        note.key("Tab");
        note.key("Tab");
        while (undo(note.editor.view));
        expect(note.text()).toBe(text);
    });

    it("are left alone when the person types the sign", async () => {
        const note = await OpenNote.with("about 5 m");
        note.select(6);
        note.type("~");
        expect(note.text()).toBe("about ~5 m");
    });

    // Each look at the clock costs 30 ms, so the editor stops reading a note before its end.
    it.each([
        ["", 0],
        [" on a slow device", 30],
    ])(
        "leave no half mark after 1,000 edits near them%s",
        async (_name, cost) => {
            let clock = Date.now();
            if (cost) vi.spyOn(Date, "now").mockImplementation(() => (clock += cost));
            const sample =
                "Some ~~struck words~~ and ~~**both** kinds~~ here.\n- a ~~list~~ line\n";
            let note = await OpenNote.with(sample);
            let seed = 7;
            const below = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
            for (let round = 0; round < 1000; round += 1) {
                const { view } = note.editor;
                const before = note.text();
                if (before.length < 30 || round % 100 === 0) {
                    void note.editor.destroy();
                    note = await OpenNote.with(sample);
                    continue;
                }
                const signs = [...before.matchAll(/~~/g)];
                const near = signs.length ? signs[below(signs.length)].index : 0;
                const at = Math.max(0, Math.min(before.length, near + below(8) - 3));
                const kind = below(5);
                note.select(at);
                if (kind === 0) note.type("\n");
                else if (kind === 1) note.type(["a", " ", "word"][below(3)]);
                else if (kind === 2) note.key("Backspace");
                else if (kind === 3) note.key("Delete");
                else {
                    const to = Math.min(before.length, at + 1 + below(12));
                    view.dispatch({ changes: { from: at, to }, userEvent: "delete.selection" });
                }
                expect(
                    strays(note),
                    `${round}: ${kind} at ${at} of ${JSON.stringify(before)}`,
                ).toBe(0);
            }
        },
        60_000,
    );
});
