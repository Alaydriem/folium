import type { ChangeSpec, EditorState, Line, TransactionSpec } from "@codemirror/state";
import type { AddedLink } from "../files/AddedLink";
import type { DropPlace } from "./DropPlace";
import { EmbedLine } from "./EmbedLine";
import { ParsedState } from "./ParsedState";

/** The change that puts links in a note. An embed always gets a line of its own. */
export class EmbedPlace {
    // Nothing embeds inside these, and a line in the middle would break them.
    private static readonly BLOCK = /^(FencedCode|CodeBlock|Table|SetextHeading[12])$/;
    // The filter for hidden marks leaves such an edit as it is.
    private static readonly AS_WRITTEN = "input.complete";

    /** `null` when the note is not read far enough to know where a link can go. */
    static changes(
        state: EditorState,
        place: DropPlace,
        links: AddedLink[],
    ): TransactionSpec | null {
        if (!ParsedState.tree(state)) return null;
        const text = links.map((link) => link.insert).join("\n");
        if (typeof place === "string") return EmbedPlace.#spec(state, place, text);
        const { from, to } = place;
        // A link beside an embed would turn it back into text.
        const beside = from === to && EmbedPlace.isEmbed(state, from);
        const apart = beside || place.ownLine;
        if (links.length === 1 && !links[0].embeds && !apart) {
            return {
                changes: { from, to, insert: text },
                selection: { anchor: from + text.length },
                userEvent: "input.paste",
            };
        }
        if (from === to) return EmbedPlace.#spec(state, from, text);
        // The chosen text goes away as with the Delete key, so no half of a mark stays.
        // Whole lines leave an empty one, which the link takes.
        const lines = state.doc.lineAt(from).from === from && state.doc.lineAt(to).from === to;
        const removed = state.update({
            changes: { from, to: lines ? to - 1 : to },
            userEvent: "delete.selection",
        });
        const left = ParsedState.of(removed.state);
        if (!left) return null;
        const spec = EmbedPlace.#spec(left, removed.changes.mapPos(from), text);
        const added = left.changes(spec.changes as ChangeSpec);
        return { ...spec, changes: removed.changes.compose(added) };
    }

    static isEmbed(state: EditorState, at: number): boolean {
        return EmbedLine.parse(state.doc.lineAt(at).text) !== null;
    }

    /** The end of the line that an embed goes under, or `null` above all the text. */
    static above(state: EditorState, place: DropPlace): number | null {
        if (place === "start") return EmbedPlace.frontMatter(state) || null;
        const at = place === "end" ? state.doc.length : place.from;
        return EmbedPlace.#target(state, at).line.to;
    }

    static inTable(state: EditorState, number: number): boolean {
        return EmbedPlace.#blockEnd(state, state.doc.line(number), /^Table$/) !== null;
    }

    static #spec(state: EditorState, place: number | "start" | "end", text: string) {
        if (place === "start") return EmbedPlace.#first(state, text);
        return EmbedPlace.#own(state, place === "end" ? state.doc.length : place, text);
    }

    static #first(state: EditorState, text: string): TransactionSpec {
        const { doc } = state;
        const end = EmbedPlace.frontMatter(state);
        if (end === doc.length) return EmbedPlace.#insert(end, end, end ? "\n" : "", text, "");
        const next = end ? doc.lineAt(end).number + 1 : 1;
        const { from } = doc.line(next);
        return EmbedPlace.#insert(from, from, "", text, `\n${EmbedPlace.#gap(state, next)}`);
    }

    static #own(state: EditorState, at: number, text: string): TransactionSpec {
        const { doc } = state;
        const { line, empty } = EmbedPlace.#target(state, at);
        const above = empty ? line.number - 1 : line.number;
        // A line right under a table would be one more row of it.
        const apart = above > 0 && EmbedPlace.inTable(state, above);
        const lead = (empty ? "" : "\n") + (apart ? "\n" : "");
        const gap = EmbedPlace.#gap(state, line.number + 1);
        return EmbedPlace.#insert(empty ? line.from : line.to, line.to, lead, text, gap);
    }

    // The line that the link goes under, or the empty line that it takes.
    static #target(state: EditorState, at: number): { line: Line; empty: boolean } {
        const here = state.doc.lineAt(at);
        const front = EmbedPlace.frontMatter(state);
        const end = here.from < front ? front : EmbedPlace.#blockEnd(state, here);
        if (end !== null) return { line: state.doc.lineAt(end), empty: false };
        return { line: here, empty: !here.text.trim() };
    }

    static #insert(from: number, to: number, lead: string, text: string, tail: string) {
        return {
            changes: { from, to, insert: lead + text + tail },
            selection: { anchor: from + lead.length + text.length },
            userEvent: EmbedPlace.AS_WRITTEN,
        };
    }

    // An empty line before a line that would otherwise become one block with the link.
    static #gap(state: EditorState, number: number): string {
        if (number > state.doc.lines) return "";
        const line = state.doc.line(number);
        const joins =
            /^ {0,3}(-+|=+)[ \t]*$/.test(line.text) ||
            EmbedPlace.#blockEnd(state, line, /^(CodeBlock|SetextHeading[12])$/) !== null;
        return joins ? "\n" : "";
    }

    static #blockEnd(state: EditorState, line: Line, names = EmbedPlace.BLOCK): number | null {
        let end: number | null = null;
        ParsedState.tree(state)?.iterate({
            from: line.from,
            to: line.to,
            enter: (node) => {
                if (names.test(node.name)) end = Math.max(end ?? 0, node.to);
            },
        });
        return end;
    }

    /** Where the fields at the top of the note end, or 0. */
    static frontMatter({ doc }: EditorState): number {
        if (doc.line(1).text.trimEnd() !== "---") return 0;
        for (let number = 2; number <= doc.lines; number += 1) {
            const line = doc.line(number);
            if (line.text.trimEnd() === "---") return line.to;
        }
        return 0;
    }
}
