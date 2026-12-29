import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import type { DropPlace } from "../../js/app/editor/DropPlace";
import { EmbedPlace } from "../../js/app/editor/EmbedPlace";
import type { AddedLink } from "../../js/app/files/AddedLink";

const LEAF: AddedLink = { path: ".attachments/leaf.png", insert: "[[leaf.png]]", embeds: true };
const PDF: AddedLink = { path: ".attachments/a.pdf", insert: "[[a.pdf]]", embeds: false };

// `|` in the text is the place. Two of them are the ends of the chosen text.
function put(marked: string, links = [LEAF], named?: "start" | "end"): string {
    const parts = named ? [marked] : marked.split("|");
    const state = EditorState.create({
        doc: parts.join(""),
        extensions: [markdown({ base: markdownLanguage })],
    });
    const from = parts[0].length;
    const to = parts.length > 2 ? from + parts[1].length : from;
    const place: DropPlace = named ?? { from, to };
    return state.update(EmbedPlace.changes(state, place, links)!).state.doc.toString();
}

describe("the place of an embed", () => {
    it("gives only the link in an empty note", () => {
        expect(put("|")).toBe("[[leaf.png]]");
        expect(put("", [LEAF], "start")).toBe("[[leaf.png]]");
        expect(put("", [LEAF], "end")).toBe("[[leaf.png]]");
    });

    it("goes after the line and never splits it", () => {
        for (const text of ["|one two", "one| two", "one two|"]) {
            expect(put(text)).toBe("one two\n[[leaf.png]]");
        }
        expect(put("# Id|eas\n\ntext\n")).toBe("# Ideas\n[[leaf.png]]\n\ntext\n");
    });

    it("takes an empty line", () => {
        expect(put("one\n|\ntwo")).toBe("one\n[[leaf.png]]\ntwo");
    });

    it("goes above or below all the text", () => {
        expect(put("one\n", [LEAF], "start")).toBe("[[leaf.png]]\none\n");
        expect(put("one\n", [LEAF], "end")).toBe("one\n[[leaf.png]]");
        expect(put("one", [LEAF], "end")).toBe("one\n[[leaf.png]]");
    });

    it("stays below the fields at the top", () => {
        const fields = "---\ntags: a\n---";
        expect(put(`${fields}\none`, [LEAF], "start")).toBe(`${fields}\n[[leaf.png]]\none`);
        expect(put(fields, [LEAF], "start")).toBe(`${fields}\n[[leaf.png]]`);
        expect(put("---\nta|gs: a\n---\none")).toBe(`${fields}\n[[leaf.png]]\none`);
    });

    it("goes after a whole block of code", () => {
        expect(put("```\na|\n\nb\n```\nend")).toBe("```\na\n\nb\n```\n[[leaf.png]]\nend");
        expect(put("|```\na\n```")).toBe("```\na\n```\n[[leaf.png]]");
    });

    it("goes after a whole table and does not become a row of it", () => {
        const table = "a | b\n--- | ---\n1 | 2";
        const state = EditorState.create({
            doc: `${table}\n\nend`,
            extensions: [markdown({ base: markdownLanguage })],
        });
        for (const at of [1, table.length, table.length + 1]) {
            const spec = EmbedPlace.changes(state, { from: at, to: at }, [LEAF]);
            const text = state.update(spec!).state.doc.toString();
            expect(text.startsWith(`${table}\n\n[[leaf.png]]\n`)).toBe(true);
            expect(text.endsWith("\nend")).toBe(true);
        }
    });

    it("goes after the line of a list or a quote, with no mark", () => {
        expect(put("- o|ne\n- two")).toBe("- one\n[[leaf.png]]\n- two");
        expect(put("> o|ne\n> two")).toBe("> one\n[[leaf.png]]\n> two");
    });

    it("makes no heading of the link and keeps the line under it", () => {
        expect(put("one\n\n|\n---\ntwo")).toBe("one\n\n[[leaf.png]]\n\n---\ntwo");
        expect(put("one\n\n|\nTitle\n---\n")).toBe("one\n\n[[leaf.png]]\n\nTitle\n---\n");
        expect(put("Title\n===", [LEAF], "start")).toBe("[[leaf.png]]\n\nTitle\n===");
        expect(put("Ti|tle\n===\ntwo")).toBe("Title\n===\n[[leaf.png]]\ntwo");
    });

    it("puts a file that is not drawn at the exact place", () => {
        expect(put("one |two", [PDF])).toBe("one [[a.pdf]]two");
        expect(put("one |two| three", [PDF])).toBe("one [[a.pdf]] three");
    });

    it("knows the line that it goes under", () => {
        const under = (text: string, place: DropPlace) => {
            const extensions = [markdown({ base: markdownLanguage })];
            return EmbedPlace.above(EditorState.create({ doc: text, extensions }), place);
        };
        expect(under("one\ntwo", { from: 1, to: 1 })).toBe(3);
        expect(under("```\na\n```\nend", { from: 4, to: 4 })).toBe(9);
        expect(under("one\ntwo", "end")).toBe(7);
        expect(under("one", "start")).toBeNull();
        expect(under("---\na: b\n---\none", "start")).toBe(12);
    });

    it("does not put a link on the line of an embed", () => {
        expect(put("[[leaf.png]]|\nend", [PDF])).toBe("[[leaf.png]]\n[[a.pdf]]\nend");
    });

    it("gives several files one line each, in their order", () => {
        expect(put("o|ne\ntwo", [PDF, LEAF, PDF])).toBe(
            "one\n[[a.pdf]]\n[[leaf.png]]\n[[a.pdf]]\ntwo",
        );
    });

    it("takes the place of the chosen text", () => {
        expect(put("one |two| three")).toBe("one  three\n[[leaf.png]]");
        expect(put("one\n|two|\nthree")).toBe("one\n[[leaf.png]]\nthree");
        expect(put("one\n|two\n|three")).toBe("one\n[[leaf.png]]\nthree");
    });
});
