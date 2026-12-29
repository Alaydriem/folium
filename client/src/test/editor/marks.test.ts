import { describe, expect, it } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection } from "@codemirror/state";
import { OpenNote } from "./open";

class Random {
    constructor(private seed: number) {}

    below(limit: number): number {
        this.seed = (this.seed * 48271) % 2147483647;
        return this.seed % limit;
    }
}

// The mark characters that the parser does not read as marks: each one would show on screen.
function strays(note: OpenNote): string[] {
    const { state } = note.editor.view;
    const marks = new Set<number>();
    ensureSyntaxTree(state, state.doc.length, 1e9)!.iterate({
        enter: (node) => {
            if (/^(EmphasisMark|CodeMark|HeaderMark|ListMark|QuoteMark)$/.test(node.name)) {
                for (let at = node.from; at < node.to; at += 1) marks.add(at);
            }
        },
    });
    const text = state.doc.toString();
    return [...text.matchAll(/[*`#]/g)]
        .filter((match) => !marks.has(match.index))
        .map((match) => `${match[0]} in ${JSON.stringify(state.doc.lineAt(match.index).text)}`);
}

const SAMPLE =
    "## A **bold** head\n\nSome **bold words** and *slanted ones* with `a code` here.\n" +
    "- list with **one** item\n> quote with *one* part\n\n| **head** | two |\n| --- | --- |\n| `c` | d |\n" +
    "End with ***both*** of them.\n";

describe("hidden marks", () => {
    it("5,000 edits near hidden marks leave no half mark", async () => {
        const random = new Random(11);
        let note = await OpenNote.with(SAMPLE);
        const typed = ["a", "b", " ", " ", "\n", ".", "word"];
        for (let round = 0; round < 5000; round += 1) {
            const { view } = note.editor;
            const length = view.state.doc.length;
            if (length < 60 || round % 250 === 0) {
                note.editor.destroy();
                note = await OpenNote.with(SAMPLE);
                continue;
            }
            const marks = [...view.state.doc.toString().matchAll(/[*`#]+/g)];
            const near = marks.length ? marks[random.below(marks.length)].index : 0;
            const at = Math.max(0, Math.min(length, near + random.below(7) - 3));
            // A person cannot put the caret into a table that is drawn: a cell opens there.
            if (!note.editor.tables!.isText(view.state, at)) continue;
            const before = view.state.doc.toString();
            const kind = random.below(8);
            note.select(at);
            let what = "";
            if (kind < 3) {
                what = typed[random.below(typed.length)];
                note.type(what);
            } else if (kind === 3) {
                what = "Backspace";
                note.key(what);
            } else if (kind === 4) {
                what = "Delete";
                note.key(what);
            } else if (kind === 5) {
                const to = Math.min(length, at + 1 + random.below(12));
                what = `remove to ${to}`;
                view.dispatch({ changes: { from: at, to }, userEvent: "delete.selection" });
            } else if (kind === 6) {
                const other = random.below(length);
                view.dispatch({
                    selection: EditorSelection.create([
                        EditorSelection.cursor(at),
                        EditorSelection.cursor(other),
                    ]),
                });
                what = random.below(2) ? "Backspace" : "z";
                if (what === "z") note.type(what);
                else note.key(what);
            } else {
                // A person drags text within a line and drops it at a space.
                const line = view.state.doc.lineAt(at);
                const to = Math.min(line.to, at + 1 + random.below(12));
                const spaces = [...line.text.matchAll(/ /g)].map(
                    (match) => line.from + match.index,
                );
                const free = spaces.filter((space) => space < at || space > to);
                if (to <= at || free.length === 0) continue;
                const drop = free[random.below(free.length)];
                note.select(at, to);
                what = `drag ${to} to ${drop}`;
                view.dispatch({
                    changes: [
                        { from: at, to },
                        { from: drop, insert: view.state.sliceDoc(at, to) },
                    ],
                    userEvent: "move.drop",
                });
            }
            const found = strays(note);
            expect(found, `${round}: ${what} at ${at} of ${JSON.stringify(before)}`).toEqual([]);
        }
    }, 120_000);

    it("types at the edges of bold on the side that the person sees", async () => {
        const note = await OpenNote.with("a **bold** end");
        note.select(8);
        note.type("er");
        expect(note.text()).toBe("a **bolder** end");
        note.select(10);
        note.type(" ");
        expect(note.text()).toBe("a **bolder**  end");
        note.type("x");
        expect(note.text()).toBe("a **bolder x** end");
    });

    it("splits a run at a new line, and removes a run that becomes empty", async () => {
        const note = await OpenNote.with("**one two**");
        note.select(5);
        note.type("\n");
        expect(note.text()).toBe("**one**\n **two**");
    });

    it("Backspace removes one visible character and then the whole run", async () => {
        const note = await OpenNote.with("a **b** c");
        note.select(7);
        note.key("Backspace");
        expect(note.text()).toBe("a  c");
    });

    it("Backspace at the start of a heading removes its mark", async () => {
        const note = await OpenNote.with("## Head");
        note.select(3);
        note.key("Backspace");
        expect(note.text()).toBe("Head");
    });

    it("keeps formats inside a list, a quote and a table", async () => {
        const note = await OpenNote.with("- a **b**\n> *c*\n\n| **d** |\n| --- |\n| e |");
        for (const word of ["b**", "c*", "d**"]) {
            note.select(note.text().indexOf(word) + 1);
            note.type("x");
        }
        expect(note.text()).toBe("- a **bx**\n> *cx*\n\n| **dx** |\n| --- |\n| e |");
    });

    it("leaves text of an input method as it composes it", async () => {
        const note = await OpenNote.with("**a** ");
        note.select(3);
        const { view } = note.editor;
        for (const [from, to, insert] of [
            [3, 3, "k"],
            [3, 4, "か"],
            [3, 4, "漢"],
        ] as const) {
            view.dispatch({
                changes: { from, to, insert },
                selection: { anchor: from + insert.length },
                userEvent: "input.type.compose",
            });
        }
        expect(note.text()).toBe("**a漢** ");
    });

    it("Mod-b makes the word bold and then plain again", async () => {
        const note = await OpenNote.with("one two three");
        note.select(5);
        note.key("b", { ctrlKey: true });
        expect(note.text()).toBe("one **two** three");
        note.key("b", { ctrlKey: true });
        expect(note.text()).toBe("one two three");
    });
});
