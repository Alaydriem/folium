import { undo } from "@codemirror/commands";
import { afterEach, describe, expect, it } from "vitest";
import type { LineKind } from "../../js/app/editor/LineKind";
import { FormatTools } from "../../js/app/editor/FormatTools";
import { LineStyle } from "../../js/app/editor/LineStyle";
import { LinkFormat } from "../../js/app/editor/LinkFormat";
import { OpenNote } from "./open";

const LINES: Record<LineKind, string> = {
    text: "Mint",
    h1: "# Mint",
    h2: "## Mint",
    h3: "### Mint",
    list: "- Mint",
    check: "- [ ] Mint",
    quote: "> Mint",
};
const KINDS = Object.keys(LINES) as LineKind[];

afterEach(() => OpenNote.closeAll());

describe.each([false, true])("text style, marks in sight: %s", (showMarks) => {
    /** One change, its result, and one Undo that gives the old text. */
    async function set(
        text: string,
        kind: LineKind,
        result: string,
        [from, to] = [0, text.length],
    ): Promise<OpenNote> {
        const note = await OpenNote.with(text, { showMarks });
        const { view } = note.editor;
        note.select(from, to);
        LineStyle.set(view, kind);
        expect(note.text()).toBe(result);
        if (text !== result) undo(view);
        expect(note.text()).toBe(text);
        LineStyle.set(view, kind);
        return note;
    }

    it("changes each kind into each other kind", async () => {
        for (const from of KINDS) {
            for (const to of KINDS) {
                const note = await set(LINES[from], to, LINES[to]);
                expect(LineStyle.of(note.editor.view.state)).toBe(to);
            }
        }
    });

    it("takes the whole line for a part of it, and leaves the line after a triple click", async () => {
        const note = await set("one two\nthree", "h2", "## one two\nthree", [4, 7]);
        const { from, to } = note.editor.view.state.selection.main;
        expect(note.editor.view.state.sliceDoc(from, to)).toBe("two");
        await set("one\ntwo", "list", "- one\ntwo", [0, 4]);
    });

    it("keeps the place of a list line only where the new style can have one", async () => {
        const at: [number, number] = [10, 11];
        await set("- a\n    - b", "h1", "- a\n# b", at);
        await set("- a\n    - b", "check", "- a\n    - [ ] b", at);
        await set("- a\n    - b", "text", "- a\n\nb", at);
        await set("> - b", "check", "> - [ ] b");
    });

    it("changes a done box, a small heading and a numbered line", async () => {
        await set("- [x] a", "list", "- a");
        await set("- [x] a", "check", "- [x] a");
        await set("#### a", "h2", "## a");
        await set("1. x\n2. y", "list", "- x\n- y");
    });

    it("keeps a number or a sign that is a word", async () => {
        const word: [number, number] = [9, 12];
        await set("- [ ] 1. Sow beans", "list", "- 1. Sow beans", word);
        await set("- [ ] 1. Sow beans", "text", "1. Sow beans", word);
        await set("- 1. Sow beans", "check", "- [ ] 1. Sow beans", [5, 8]);
        await set("Mint in\n2019. It grew.", "h1", "Mint in\n# 2019. It grew.", [14, 16]);
        await set("# 1. Beds", "text", "1. Beds");
        await set("1. Beds", "h1", "# 1. Beds");
    });

    it("changes nothing when a word would become a mark", async () => {
        for (const kind of ["list", "text", "quote"] as const) {
            await set("- [ ] # of pots: 4", kind, "- [ ] # of pots: 4", [8, 10]);
        }
        await set("- [ ] # of pots: 4", "h1", "# # of pots: 4", [8, 10]);
    });

    it("keeps normal text apart from the lines around it", async () => {
        await set("# Beds\n---\nend", "text", "Beds\n\n---\nend", [2, 6]);
        await set("> a\n> b", "text", "> a\n\nb", [6, 7]);
        await set("- a\n- b", "text", "- a\n\nb", [6, 7]);
        await set("1. a\n2. b", "text", "a\n\n2. b", [3, 4]);
    });

    it("changes an item with no words, also right under a text", async () => {
        await set("- [ ] ", "list", "- ");
        await set("a\n- ", "check", "a\n- [ ] ", [4, 4]);
    });

    it("leaves empty lines empty, but keeps a quote in one piece", async () => {
        await set("a\n\nb", "h1", "# a\n\n# b");
        await set("a\n\nb", "list", "- a\n\n- b");
        await set("a\n\nb", "quote", "> a\n>\n> b");
        await set("> a\n>\n> b", "text", "a\n\nb");
    });

    it("does not pull the next line into a quote", async () => {
        await set("a\nb", "quote", "> a\n\nb", [0, 1]);
    });

    it("keeps the cursor on its line, behind the mark", async () => {
        for (const [text, at, kind, result, head] of [
            ["a\nb", 1, "quote", "> a\n\nb", 3],
            ["\nb", 0, "quote", "> \n\nb", 2],
            ["- a", 0, "h2", "## a", 3],
        ] as const) {
            const note = await set(text, kind, result, [at, at]);
            expect(note.editor.view.state.selection.main.head).toBe(head);
        }
    });

    it("starts a style on an empty line, with the cursor behind the mark", async () => {
        const note = await set("", "check", "- [ ] ");
        expect(note.editor.view.state.selection.main.head).toBe(6);
    });

    it("says mixed for lines of several kinds", async () => {
        const note = await OpenNote.with("# a\n\n- b", { showMarks });
        note.select(0, 8);
        expect(LineStyle.of(note.editor.view.state)).toBe("mixed");
    });

    it("names a small heading", async () => {
        const note = await OpenNote.with("#### a\n\nb", { showMarks });
        note.select(0, 6);
        expect(FormatTools.style(note.editor.view.state)).toBe("Heading");
        note.select(0, 9);
        expect(FormatTools.style(note.editor.view.state)).toBe("Mixed");
    });

    it("is off in code, in a table and on a divider", async () => {
        for (const text of ["```\nMint\n```", "| Mint | b |\n| --- | --- |\n| c | d |", "- - -"]) {
            const note = await OpenNote.with(text, { showMarks });
            const at = Math.max(0, text.indexOf("Mint"));
            note.select(at, at + 4);
            expect(LineStyle.can(note.editor.view.state)).toBe(false);
            LineStyle.set(note.editor.view, "h1");
            expect(note.text()).toBe(text);
        }
    });

    async function link(text: string, words: string, result: string | null): Promise<void> {
        const note = await OpenNote.with(text, { showMarks });
        const at = text.indexOf(words);
        note.select(at, at + words.length);
        const { view } = note.editor;
        expect(LinkFormat.can(view.state), text).toBe(result !== null);
        LinkFormat.make(view);
        expect(note.text()).toBe(result ?? text);
        if (result !== null) undo(view);
        expect(note.text()).toBe(text);
    }

    it("makes a link of words on one line, without their spaces and marks", async () => {
        await link("one two three", " two ", "one [[two]] three");
        await link("one **two** three", "two", "one **[[two]]** three");
        await link("one **two** three", "one **two**", "[[one two]] three");
    });

    it("keeps the mark of a line, and the line end, outside a link", async () => {
        for (const mark of ["- ", "# ", "> ", "- [ ] "]) {
            await link(`${mark}Mint`, `${mark}Mint`, `${mark}[[Mint]]`);
        }
        await link("Mint\nBasil", "Mint\n", "[[Mint]]\nBasil");
    });

    it("makes no link that would be broken", async () => {
        await link("one\ntwo", "one\ntwo", null);
        await link("a **b c** d", "a **b", null);
        await link("see [[Mint]]", "Mint", null);
        await link("see [mint](a.md)", "mint", null);
        await link("a `code` b", "code", null);
        await link("a [b] c", "[b]", null);
    });

    it("opens the picker of notes on the new link", async () => {
        let open = false;
        const picker = (state: unknown) => (open = state !== null);
        const note = await OpenNote.with("one two", { showMarks, picker });
        note.focus();
        note.select(4, 7);
        LinkFormat.make(note.editor.view);
        await expect.poll(() => open).toBe(true);
    });
});
