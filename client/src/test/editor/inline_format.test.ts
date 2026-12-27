import { undo } from "@codemirror/commands";
import { EditorState, Prec, StateEffect } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { ChosenLines } from "../../js/app/editor/ChosenLines";
import { InlineFormat } from "../../js/app/editor/InlineFormat";
import type { InlineKind } from "../../js/app/editor/InlineKind";
import { CodeFence } from "../../js/app/editor/CodeFence";
import { InlineRewrite } from "../../js/app/editor/InlineRewrite";
import { OpenNote } from "./open";

const KINDS: InlineKind[] = ["bold", "italic", "strike", "code"];

describe.each([false, true])("inline formats, marks in sight: %s", (showMarks) => {
    /** `[` and `]` hold the selection of the text. */
    async function open(marked: string): Promise<OpenNote> {
        const from = marked.indexOf("[|");
        const to = marked.indexOf("|]") - 2;
        const note = await OpenNote.with(marked.replace("[|", "").replace("|]", ""), { showMarks });
        note.select(from, to);
        return note;
    }

    const chosen = ({ editor: { view } }: OpenNote) => {
        const { from, to } = view.state.selection.main;
        return view.state.sliceDoc(from, to);
    };

    /** One press, its result, and one Undo that gives the old text. */
    async function press(marked: string, kind: InlineKind, result: string): Promise<OpenNote> {
        const undone = await open(marked);
        const before = undone.text();
        InlineFormat.toggle(undone.editor.view, kind);
        expect(undone.text()).toBe(result);
        undo(undone.editor.view);
        expect(undone.text()).toBe(before);

        const note = await open(marked);
        InlineFormat.toggle(note.editor.view, kind);
        return note;
    }

    it("format one word, a part of a word, and no spaces at the ends", async () => {
        await press("one [|two|] three", "bold", "one **two** three");
        await press("one t[|w|]o three", "italic", "one t*w*o three");
        const note = await press("one[| two |]three", "strike", "one ~~two~~ three");
        expect(chosen(note)).toBe("two");
    });

    it("give each paragraph its own pair", async () => {
        await press("[|one\n\ntwo|]", "bold", "**one**\n\n**two**");
    });

    it("go after the marks of a line", async () => {
        await press(
            "[|- [ ] Mint\n> Basil\n## Beds\n1. Thyme\n> - Sage|]",
            "bold",
            "- [ ] **Mint**\n> **Basil**\n## **Beds**\n1. **Thyme**\n> - **Sage**",
        );
    });

    it("leave the next line of a triple click", async () => {
        await press("[|one\n|]two", "bold", "**one**\ntwo");
    });

    it("go to all of a mixed selection, and then away", async () => {
        const note = await press("[|one **two** three|]", "bold", "**one two three**");
        InlineFormat.toggle(note.editor.view, "bold");
        expect(note.text()).toBe("one two three");
    });

    it("join a run that the selection starts, ends or touches", async () => {
        await press("**one t[|wo** three|]", "bold", "**one two three**");
        await press("[|one **tw|]o three**", "bold", "**one two three**");
        await press("**one**[|two|]", "bold", "**onetwo**");
        await press("**one** [|and|] **two**", "bold", "**one** **and** **two**");
    });

    it("leave the rest of a run when a part goes", async () => {
        await press("**one [|two|] three**", "bold", "**one** two **three**");
        await press("**one\n[|two|]**", "bold", "**one**\ntwo");
    });

    it("know bold inside italic, and the other signs", async () => {
        await press("***[|both|]***", "bold", "*both*");
        await press("***[|both|]***", "italic", "**both**");
        await press("__[|word|]__", "bold", "word");
        await press("_[|word|]_", "italic", "word");
    });

    it("never cross the marks of another format", async () => {
        await press("**bold [|part** and|] end", "strike", "**bold ~~part~~** ~~and~~ end");
        await press("[|a **bold|] part**", "strike", "~~a~~ **~~bold~~ part**");
        await press("[|a **b** c|]", "strike", "~~a **b** c~~");
        await press("[|a **b** c|]", "code", "`a` **`b`** `c`");
        await press("~~a **[|b|] c** d~~", "strike", "~~a~~ **b ~~c~~** ~~d~~");
    });

    it("take a link, an address and code whole", async () => {
        await press("see [[Gar[|den]] now|]", "bold", "see **[[Garden]] now**");
        await press("a `co[|de` b|]", "bold", "a **`code` b**");
        await press("a [|x [te|]xt](b.md) c", "bold", "a **x [text](b.md)** c");
        await press("a [te[|xt|]](b.md) c", "bold", "a [te**xt**](b.md) c");
    });

    it("keep the cells of a table apart", async () => {
        await press(
            "[|| a | b |\n| --- | --- |\n| c | d ||]",
            "bold",
            "| **a** | **b** |\n| --- | --- |\n| **c** | **d** |",
        );
    });

    it("leave a sign out where Markdown would not read the marks", async () => {
        await press("[|one.|]two", "bold", "**one**.two");
        await press("one[|(two|]", "bold", "one(**two**");
    });

    it("keep the same words selected", async () => {
        const note = await press("one [|two|] three", "bold", "one **two** three");
        expect(chosen(note)).toBe("two");
        for (const kind of ["italic", "strike", "code"] as const) {
            InlineFormat.toggle(note.editor.view, kind);
            expect(chosen(note)).toBe("two");
            expect(InlineFormat.active(note.editor.view.state, kind)).toBe(true);
        }
        for (const kind of KINDS) InlineFormat.toggle(note.editor.view, kind);
        expect(note.text()).toBe("one two three");
    });

    it("step out of a run at its end, and back in", async () => {
        const note = await OpenNote.with("**one** two", { showMarks });
        const head = () => note.editor.view.state.selection.main.head;
        note.select(5);
        InlineFormat.toggle(note.editor.view, "bold");
        expect(head()).toBe(7);
        InlineFormat.toggle(note.editor.view, "bold");
        expect(head()).toBe(5);
        expect(note.text()).toBe("**one** two");
    });

    it("work in a long note, far below what is on the screen", async () => {
        const text = "Some **bold** and *thin* words.\n\n- one ~~two~~ three\n".repeat(400);
        const note = await OpenNote.with(text, { showMarks });
        note.select(0, text.length);
        InlineFormat.toggle(note.editor.view, "bold");
        expect(note.text()).toBe(
            "**Some bold and *thin* words.**\n\n- **one ~~two~~ three**\n".repeat(400),
        );
    });

    it("put a longer fence around text with a backtick", async () => {
        const note = await press("[|a ` b|]", "code", "`` a ` b ``");
        InlineFormat.toggle(note.editor.view, "code");
        expect(note.text()).toBe("a ` b");
    });

    it("make a block of several lines of code, and take it away", async () => {
        for (const [marked, result] of [
            ["x\n[|one\n\ntwo|]\ny", "x\n```\none\n\ntwo\n```\ny"],
            ["[|a ``` b\nc|]", "````\na ``` b\nc\n````"],
            ["> [|a\n> b|]", "> ```\n> a\n> b\n> ```"],
        ]) {
            const note = await press(marked, "code", result);
            expect(InlineFormat.active(note.editor.view.state, "code")).toBe(true);
            InlineFormat.toggle(note.editor.view, "code");
            expect(note.text()).toBe(marked.replace("[|", "").replace("|]", ""));
        }
    });

    it("are off inside a block of code", async () => {
        const text = "```\none [|two|] three\n```";
        for (const kind of KINDS) {
            const note = await open(text);
            expect(InlineFormat.can(note.editor.view.state, kind)).toBe(false);
            const before = note.text();
            InlineFormat.toggle(note.editor.view, kind);
            expect(note.text()).toBe(before);
        }
    });

    it("are off on an empty line of a block of code", async () => {
        const text = "```\na\n\n\nb\n```";
        for (const kind of KINDS) {
            const note = await OpenNote.with(text, { showMarks });
            note.select(6);
            expect(InlineFormat.can(note.editor.view.state, kind)).toBe(false);
            InlineFormat.toggle(note.editor.view, kind);
            expect(note.text()).toBe(text);
        }
    });

    it("keep the mark of a list line when a block of code goes", async () => {
        await press("- ```\n  [|code|]\n  ```", "code", "- code");
        await press("> - ```\n>   [|a\n>   b|]\n>   ```", "code", "> - a\n>   b");
    });

    it("leave the mark of a callout in its place", async () => {
        const text = "[|> [!note] Title\n> body|]";
        await press(text, "bold", "> [!note] **Title**\n> **body**");
        await press("[|> [!tip]- Title|]", "italic", "> [!tip]- *Title*");
    });

    it("make no block of a part of a table", async () => {
        const note = await open("[|| a | b |\n| - | - ||]\n| c | d |");
        const before = note.text();
        expect(InlineFormat.can(note.editor.view.state, "code")).toBe(false);
        InlineFormat.toggle(note.editor.view, "code");
        expect(note.text()).toBe(before);
    });

    it("change nothing in a note that is only read", async () => {
        const note = await OpenNote.with("one two", { showMarks });
        note.editor.view.dispatch({
            effects: StateEffect.appendConfig.of(Prec.highest(EditorState.readOnly.of(true))),
        });
        note.select(0, 3);
        InlineFormat.toggle(note.editor.view, "bold");
        expect(note.text()).toBe("one two");
    });

    it("leave no stray mark and no lost word, for any selection", async () => {
        const samples = [
            "Some **bold words** and *slanted ones* with `a code` and ~~old~~ text.",
            "- [ ] a **b *c* d** e\n> quote ~~with~~ (one) part.\n\n## Head **two**",
            "a [[Garden plan|plan]] and [a **link**](b.md), ***both*** end\nnext **line\nover** it",
        ];
        const plain = (text: string) => text.replace(/[*~`\s]/g, "");
        let seed = 5;
        const below = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
        for (const sample of samples) {
            const note = await OpenNote.with(sample, { showMarks });
            const { view } = note.editor;
            for (let round = 0; round < 250; round += 1) {
                const before = view.state.doc.toString();
                const kind = KINDS[below(3)];
                note.select(below(before.length), below(before.length));
                const { anchor, head } = view.state.selection.main;
                InlineFormat.toggle(view, kind);
                const after = note.text();
                const what = `${kind} ${anchor}-${head} of ${JSON.stringify(before)}`;
                expect(plain(after), what).toBe(plain(before));
                if (anchor !== head) expect(after, what).not.toContain("****");
                view.dispatch({ changes: { from: 0, to: after.length, insert: sample } });
            }
        }
    }, 60_000);
});

describe("chosen lines", () => {
    it("know where the words start", async () => {
        const note = await OpenNote.with("> - [x] Mint\n### Beds\n\nend");
        note.select(0, 22);
        const lines = ChosenLines.of(note.editor.view.state);
        expect(lines.map(({ text, line }) => text - line.from)).toEqual([8, 4]);
        expect(lines.map(({ from, to }) => [from, to])).toEqual([
            [8, 12],
            [17, 21],
        ]);
    });
});

describe("the early stop of a tool", () => {
    // Runs over two lines, runs in runs, lines with only marks, links, tables and code.
    const TEXTS = [
        "one\n**two\nthree** four",
        "**a**\n\n**b**\n\nc",
        "**a _b_**\n_c_ ~~d~~\n`e` f",
        "- **a**\n- [ ] **b**\n\n> **c**",
        "# **a**\n\n---\n\n**b**",
        "**a**\n\n****\n\n** **\n\n**b**",
        "**[[a|b]]** [c](d.md)\n**[e](f.md)**",
        "**a**\n```\n**b**\n```\n**c**",
        "    **a**\n\n**b**\n    c",
        "| **a** | b |\n| --- | --- |\n| **c** | **d** |",
        "***a***\n*b*\n**c**",
        "`a`\n`` b ` ``\n\\*c\\*",
        "(**a**)\n**b!**\n  \n!",
    ];

    it.each(TEXTS)("gives the answer of the whole selection, in %j", async (text) => {
        const note = await OpenNote.with(text);
        let on = 0;
        for (let from = 0; from < text.length; from += 1) {
            for (let to = from + 1; to <= text.length; to += 1) {
                note.select(from, to);
                const { state } = note.editor.view;
                for (const kind of ["bold", "italic", "strike", "code"] as const) {
                    const fence = kind === "code" && CodeFence.active(state);
                    const block = kind === "code" && CodeFence.wants(state);
                    const rewrite = new InlineRewrite(state, kind);
                    const parts = ChosenLines.of(state).flatMap((line) =>
                        rewrite.parts(line.from, line.to),
                    );
                    const what = `${kind} from ${from} to ${to}`;
                    const active = InlineFormat.active(state, kind);
                    if (!fence) expect(active, what).toBe(rewrite.covers(parts));
                    if (!block) {
                        expect(InlineFormat.can(state, kind), what).toBe(parts.length > 0);
                    }
                    if (active) on += 1;
                }
            }
        }
        // The texts must hold both answers.
        expect(on).toBeGreaterThan(0);
    });
});
