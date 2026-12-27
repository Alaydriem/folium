import { undo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { OpenNote } from "./open";

const RUNS = /^(StrongEmphasis|Emphasis|Strikethrough|InlineCode|ATXHeading\d)$/;

const TEXTS = [
    "# Beds",
    "one\n\n## Beds here\n\nend",
    "# **Beds** here",
    "- # Beds",
    "a **Mint** b",
    "a **Mint!** b",
    "a **(Mint)** b",
    "a _Mint_ b",
    "a *Mint tea* b",
    "a ~~Mint~~ b",
    "a `Mint` b",
    "a ***Mint*** b",
    "a **Mint and *tea*** b",
    "**Mint** and *tea*",
    "- **Mint** b",
    "- [ ] a **Mint**",
    "* Mint",
    "* [ ] a *Mint*",
    "`a` `b` c",
    "_a_ _b_ c",
    "**a** *b* c",
];

/** The hidden formats of each letter, in the order of the text. */
function formats(note: OpenNote): string[] {
    const { state } = note.editor.view;
    const tree = ensureSyntaxTree(state, state.doc.length, 1e9)!;
    return [...note.text().matchAll(/[A-Za-z]/g)].map((letter) => {
        const names: string[] = [];
        for (let node = tree.resolveInner(letter.index, 1); node.parent; node = node.parent) {
            if (RUNS.test(node.name)) names.push(node.name);
        }
        return `${letter[0]} ${names.sort().join(" ")}`;
    });
}

async function put(text: string, at: number, insert: string, event: string): Promise<OpenNote> {
    const note = await OpenNote.with(text);
    const { view } = note.editor;
    note.select(at);
    view.dispatch(view.state.replaceSelection(insert), { userEvent: event });
    return note;
}

describe.each(["input.type", "input.paste"])("one input with several lines, %s", (event) => {
    it.each([
        ["# Beds", 2, "\n12", "\n# 12Beds"],
        ["# Beds", 0, "\n12", "\n# 12Beds"],
        ["# Beds", 2, "12\n34\n56", "12\n34\n# 56Beds"],
        ["# Beds", 2, "\n", "\n# Beds"],
        ["# Beds", 2, "12\n", "12\n# Beds"],
        ["# Beds", 2, "1\n- 2", "1\n- # 2Beds"],
        ["# Beds", 2, "1\n## 2", "1\n# 2Beds"],
        ["# Beds", 6, "1\n2", "# Beds1\n2"],
        ["# **Beds**", 4, "\n12", "\n# **12Beds**"],
        ["- # Beds", 4, "1\n2", "- 1\n# 2Beds"],
        ["> # Beds", 4, "1\n2", "> 1\n# 2Beds"],
        ["- Mint", 2, "\n12", "\n- 12Mint"],
        ["- Mint", 0, "\n12", "\n- 12Mint"],
        ["- Mint", 0, "12", "- 12Mint"],
        ["- Mint", 2, "1\n2", "- 1\n2Mint"],
        ["- [ ] Mint", 6, "\n12", "\n- [ ] 12Mint"],
        ["- [ ] Mint", 2, "12", "- [ ] 12Mint"],
        ["- a\n  - Mint", 8, "\n12", "- a\n\n  - 12Mint"],
        ["> Mint", 2, "1\n2", "> 1\n2Mint"],
        ["a **Mint** b", 4, "1\n2", "a 1\n**2Mint** b"],
        ["a **Mint** b", 6, "1\n2", "a **Mi1**\n**2nt** b"],
        ["a **Mint** b", 8, "1\n2", "a **Mint1**\n2 b"],
        ["a **Mint** b", 10, "1\n2", "a **Mint**1\n2 b"],
        ["a **Mint!** b", 11, "1\n2", "a **Mint!1**\n2 b"],
        ["a ***Mint*** b", 9, "1 \n2", "a ***Mint1*** \n2 b"],
        ["a [[Mint]] b", 10, "1\n2", "a [[Mint]]1\n2 b"],
    ])("in %j at %i, %j gives %j", async (text, at, insert, result) => {
        const note = await put(text, at, insert, event);
        expect(note.text()).toBe(result);
        undo(note.editor.view);
        expect(note.text()).toBe(text);
    });
});

describe("letters at the start and the end of a line", () => {
    const REST = "\n\nBeans\n";

    // Home and End put the cursor outside the marks of a run.
    it.each([
        ["- # Mint", 0, "\n- # XYMint"],
        ["- # Mint", 8, "- # Mint\nXY"],
        ["**Mint!**", 0, "\nXY**Mint!**"],
        ["**Mint!**", 9, "**Mint!**\nXY"],
        ["*italic*", 0, "\nXY*italic*"],
        ["*italic*", 8, "*italic*\nXY"],
        ["_italic_", 0, "\n_XYitalic_"],
        ["_italic_", 8, "_italic_\nXY"],
        ["Mint ", 0, "\nXYMint "],
        ["Mint ", 5, "Mint \nXY"],
    ])("in %j at %i, with a line end before them, give %j", async (text, at, result) => {
        const note = await put(text + REST, at, "\nXY", "input.type");
        expect(note.text()).toBe(result + REST);
    });

    it.each([
        ["**bold**", 0, "XY**bold**"],
        ["*italic*", 0, "XY*italic*"],
        ["_italic_", 0, "_XYitalic_"],
        ["**bold**", 8, "**bold**XY"],
        ["*italic*", 8, "*italic*XY"],
        ["_italic_", 8, "_italicXY_"],
    ])("in %j at %i, one by one, give %j", async (text, at, result) => {
        const note = await OpenNote.with(text);
        const before = formats(note);
        note.select(at);
        note.type("X");
        note.type("Y");
        expect(note.text()).toBe(result);
        const old = formats(note).filter((letter) => !/^[XY] /.test(letter));
        expect(old).toEqual(before);
    });

    it("beside the `_` of italic would end it, so they go inside", async () => {
        expect(formats(await OpenNote.with("XY*italic*"))).toContain("i Emphasis");
        expect(formats(await OpenNote.with("XY_italic_"))).not.toContain("i Emphasis");
    });
});

describe("an input never takes the format of the text around it", () => {
    const INPUTS = [
        "12",
        "12 ",
        " 12",
        "\n",
        "\n12",
        "12\n",
        "12\n34",
        "12\n\n34",
        "12 \n 34",
        "1\n2\n3",
        "1\n- 2",
        "1.\n(2)",
    ];

    it.each(TEXTS)("in %j", async (text) => {
        const note = await OpenNote.with(text);
        const { view } = note.editor;
        const before = formats(note);
        // A line end in the words of a heading makes a second line, which is no heading.
        const heading = /^(?:- )?#+ \W*\w(.+)$/m.exec(text);
        const end = heading ? heading.index + heading[0].length : 0;
        const start = heading ? end - heading[1].length : 0;
        for (let at = 0; at <= text.length; at += 1) {
            for (const insert of INPUTS) {
                if (heading && insert.includes("\n") && at >= start && at < end) continue;
                note.select(at);
                view.dispatch(view.state.replaceSelection(insert), { userEvent: "input.type" });
                const what = `${JSON.stringify(insert)} at ${at} gives ${JSON.stringify(note.text())}`;
                expect(formats(note), what).toEqual(before);
                if (text.startsWith("* ")) expect(note.text(), what).toMatch(/^\* /m);
                undo(view);
                expect(note.text(), what).toBe(text);
            }
        }
    });

    it("keeps the next letter in bold after a word with a space", async () => {
        const note = await put("a **Mint** b", 8, "12 ", "input.type");
        expect(note.text()).toBe("a **Mint12**  b");
        note.type("3");
        expect(note.text()).toBe("a **Mint12 3** b");
    });
});

describe("an input at several cursors", () => {
    const count = (text: string, part: string | RegExp) => text.split(part).length - 1;
    const letters = (text: string) => text.replace(/[^A-Za-z]/g, "");

    /** Every pair of places, and every pair with a third place in between. */
    function* places(length: number): Generator<number[]> {
        for (let low = 0; low < length; low += 1) {
            for (let high = low + 1; high <= length; high += 1) {
                yield [low, high];
                if (high - low > 1)
                    yield [low, low + 1 + ((low * 7 + high) % (high - low - 1)), high];
            }
        }
    }

    it.each(TEXTS)(
        "loses no letter in %j",
        async (text) => {
            const note = await OpenNote.with(text);
            const { view } = note.editor;
            for (const at of places(text.length)) {
                for (const [insert, event] of [
                    ["1", "input.type"],
                    ["1 ", "input.type"],
                    ["\n", "input.type"],
                    ["\n\n", "input.paste"],
                    ["1\n2", "input.paste"],
                ]) {
                    view.dispatch({
                        selection: EditorSelection.create(
                            at.map((place) => EditorSelection.cursor(place)),
                        ),
                    });
                    view.dispatch(view.state.replaceSelection(insert), { userEvent: event });
                    const got = note.text();
                    const what = `${JSON.stringify(insert)} at ${at} gives ${JSON.stringify(got)}`;
                    expect(letters(got), what).toBe(letters(text));
                    expect(count(got, "1"), what).toBe(at.length * count(insert, "1"));
                    expect(count(got, "\n"), what).toBe(
                        count(text, "\n") + at.length * count(insert, "\n"),
                    );
                    expect(view.state.selection.ranges.length, what).toBeLessThanOrEqual(at.length);
                    undo(view);
                    expect(note.text(), what).toBe(text);
                }
            }
        },
        60_000,
    );
});

describe("keys and cursors at hidden marks", () => {
    /** The text with a `|` at each cursor. */
    function shown(note: OpenNote): string {
        const heads = note.editor.view.state.selection.ranges.map((range) => range.head);
        const text = note.text();
        return heads.reduceRight((all, at) => `${all.slice(0, at)}|${all.slice(at)}`, text);
    }

    /** Opens the text without its `|` signs, with a cursor at each of them. */
    async function open(marked: string): Promise<OpenNote> {
        const parts = marked.split("|");
        const note = await OpenNote.with(parts.join(""));
        let at = 0;
        const cursors = parts
            .slice(0, -1)
            .map((part) => EditorSelection.cursor((at += part.length)));
        note.editor.view.dispatch({ selection: EditorSelection.create(cursors) });
        return note;
    }

    it.each([
        ["1. **Mint**|\n2. Sage", "1. **Mint**\n2. |\n3. Sage"],
        ["1. **Mint|**\n2. Sage", "1. **Mint**\n2. |\n3. Sage"],
        ["- **Mint**|", "- **Mint**\n- |"],
        ["> **Mint**|", "> **Mint**\n> |"],
        ["**Mi|\nnt**", "**Mi**\n|\n**nt**"],
        ["> **Mi|\n> nt**", "> **Mi**\n> |\n> **nt**"],
        ["- **Mint |tea**", "- **Mint**\n- **|tea**"],
        ["# |Beds", "\n|# Beds"],
        ["|* Mint", "\n|* Mint"],
        ["`a`| `b`", "`a`\n|`b`"],
        ["_a_| _b_", "_a_\n|_b_"],
        ["**a**| *b*", "**a**\n|*b*"],
        ["- # |Beds", "- \n- |# Beds"],
    ])("Enter in %j gives %j", async (text, result) => {
        const note = await open(text);
        note.key("Enter");
        expect(shown(note)).toBe(result);
        undo(note.editor.view);
        expect(note.text()).toBe(text.replaceAll("|", ""));
    });

    it.each([
        ...TEXTS,
        "1. **a** _b_\n2. *c*",
        "> **a b** c\n> *d*",
        "**a _b_ `c`** d",
        "- a **b\n  c** d",
    ])("Enter at each place in %j keeps the formats", async (text) => {
        const note = await OpenNote.with(text);
        const before = formats(note);
        const heading = /^(?:- )?#+ \W*\w(.+)$/m.exec(text);
        const end = heading ? heading.index + heading[0].length : 0;
        const start = heading ? end - heading[1].length : 0;
        for (let at = 0; at <= text.length; at += 1) {
            if (heading && at >= start && at < end) continue;
            note.select(at);
            note.key("Enter");
            const what = `Enter at ${at} gives ${JSON.stringify(note.text())}`;
            expect(formats(note), what).toEqual(before);
            expect(note.editor.view.state.selection.ranges.length, what).toBe(1);
            if (note.text() !== text) undo(note.editor.view);
            expect(note.text(), what).toBe(text);
        }
    });

    it("keeps the star of a list item that moves down", async () => {
        const note = await open("|* Mint\nnext");
        note.key("ArrowDown", { altKey: true });
        expect(note.text()).toBe("next\n* Mint");
    });

    it("keeps the star of a list item with a paste of lines before its words", async () => {
        const note = await open("* |Mint");
        const { view } = note.editor;
        view.dispatch(view.state.replaceSelection("\n12"), { userEvent: "input.paste" });
        expect(note.text()).toBe("\n* 12Mint");
    });

    it("moves a line over an empty list item", async () => {
        const note = await open("next\n- |");
        note.key("ArrowUp", { altKey: true });
        expect(note.text()).toBe("- \nnext");
    });

    it("keeps each space of two lines that are dragged into a line", async () => {
        const text = "one two\n\ngo to a\n## Beds **in** May";
        const note = await OpenNote.with(text);
        note.select(9, text.length);
        const { view } = note.editor;
        view.dispatch({
            changes: [
                { from: 3, insert: text.slice(9) },
                { from: 9, to: text.length },
            ],
            userEvent: "move.drop",
        });
        expect(note.text()).toBe("onego to a\nBeds **in** May two\n\n");
    });

    it("keeps the other half in italic when a paste cuts its start", async () => {
        const note = await OpenNote.with("**a *bc* d**");
        note.select(6, 10);
        const { view } = note.editor;
        view.dispatch(view.state.replaceSelection("x "), { userEvent: "input.paste" });
        expect(formats(note)).toContain("b Emphasis StrongEmphasis");
    });

    it("ends italic inside bold when both end at the same place", async () => {
        const note = await open("**a *b|***");
        note.key("i", { ctrlKey: true });
        note.type("c");
        expect(shown(note)).toBe("**a *b*c|**");
        const spaced = await open("**a *b|***");
        spaced.key("i", { ctrlKey: true });
        spaced.type(" ");
        spaced.type("c");
        expect(shown(spaced)).toBe("**a *b* c|**");
    });

    it.each([
        ["**a| |b** tail", "\n\n"],
        ["**a| |b**", "\n\n"],
        ["**Mint|**|, tail", "\n"],
        ["# |Beds| here", "1\n2"],
    ])("loses no letter with two cursors in %j", async (text, insert) => {
        const note = await open(text);
        note.type(insert);
        const letters = (all: string) => all.replace(/[^a-z]/gi, "");
        expect(letters(note.text())).toBe(letters(text));
        expect(note.text().split("\n").length - 1).toBe(2 * (insert.split("\n").length - 1));
        undo(note.editor.view);
        expect(note.text()).toBe(text.replaceAll("|", ""));
    });

    it("keeps bold when a word at its end is corrected to a word with a space", async () => {
        const note = await OpenNote.with("a **mint teh** b");
        note.select(9, 12);
        note.type("tea ");
        expect(note.text()).toBe("a **mint tea**  b");
        note.type("1");
        expect(note.text()).toBe("a **mint tea 1** b");
    });

    it.each([
        ["|- Mint", "Buy\n1. Milk", "Buy\n- 1. MilkMint"],
        ["**10°**|", "C", "**10°C**"],
        ["**a**|~~(b)~~", "x", "**a**~~x(b)~~"],
    ])("in %j, %j gives %j", async (text, insert, result) => {
        const note = await open(text);
        note.type(insert);
        expect(note.text()).toBe(result);
    });
});
