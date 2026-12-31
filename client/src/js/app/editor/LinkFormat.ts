import { Facet, type EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { ChosenLines } from "./ChosenLines";
import { MarkSpans } from "./MarkSpans";
import { ParsedState } from "./ParsedState";

/** Makes a link of the chosen words, or an empty one that opens the picker of notes. */
export class LinkFormat {
    private static readonly CLOSED =
        /^(FencedCode|CodeBlock|InlineCode|HTMLBlock|Image|Autolink|URL)$/;

    // What takes the chosen words to the picker instead, as on a phone. It says whether it did.
    static readonly picks = Facet.define<(view: EditorView) => boolean>();

    // Set where no list of notes opens, so an empty link would have nothing to fill it.
    static readonly wordsOnly = Facet.define<boolean>();

    static can(state: EditorState): boolean {
        return !state.readOnly && LinkFormat.#words(state) !== null;
    }

    // The words that a link of the chosen text holds, and the range that it takes the place of.
    // Null where the text cannot be the words of a link.
    static words(state: EditorState): { from: number; to: number; text: string } | null {
        return state.selection.main.empty ? null : LinkFormat.#words(state);
    }

    static make(view: EditorView): boolean {
        const { state } = view;
        const words = state.readOnly ? null : LinkFormat.#words(state);
        if (!words || (!words.text && state.facet(LinkFormat.wordsOnly).length > 0)) return false;
        if (state.facet(LinkFormat.picks).some((pick) => pick(view))) return true;
        const { from, to, text } = words;
        view.dispatch({
            changes: { from, to, insert: `[[${text}]]` },
            selection: { anchor: from + 2 + text.length },
            userEvent: "format",
        });
        return true;
    }

    // The range that becomes the link and its words, or null where a link would be broken.
    static #words(state: EditorState): { from: number; to: number; text: string } | null {
        const tree = ParsedState.tree(state);
        if (!tree) return null;
        const { main } = state.selection;
        const lines = ChosenLines.of(state);
        if (lines.length > 1) return null;
        // The mark of a list, a heading or a quote is no part of the words.
        const { line } = lines[0];
        let { from, to } = lines[0];
        const chosen = state.sliceDoc(from, to);
        from += chosen.length - chosen.trimStart().length;
        to = Math.max(from, to - (chosen.length - chosen.trimEnd().length));
        const start = from;
        const end = to;
        const spans = MarkSpans.around(state, from, to).filter((span) => span.name !== "Heading");
        for (const { from: low, open, close, to: high } of [...spans].reverse()) {
            if (to <= low || from >= high || (from >= open && to <= close)) continue;
            // Half a run would leave one mark in the link and one outside it.
            if (from > open || to < close) return null;
            from = Math.min(from, low);
            to = Math.max(to, high);
        }
        const meets = (low: number, high: number) =>
            main.empty ? low < start && start < high : low < end && high > start;
        let open = true;
        tree.iterate({
            from: line.from,
            to: line.to,
            enter: ({ name, from: low, to: high, node }) => {
                const link = name === "Link" && node.getChild("URL");
                if ((link || LinkFormat.CLOSED.test(name)) && meets(low, high)) open = false;
            },
        });
        for (const match of line.text.matchAll(/\[\[[^[\]\n]*\]\]/g)) {
            const low = line.from + match.index;
            if (meets(low, low + match[0].length)) open = false;
        }
        // Marks have no place in the name of a note.
        let text = "";
        const marks = MarkSpans.marks(spans);
        for (let at = from; at < to; at += 1) {
            if (!marks.some(([low, high]) => low <= at && at < high)) {
                text += state.sliceDoc(at, at + 1);
            }
        }
        return open && !/[[\]|]/.test(text) ? { from, to, text } : null;
    }
}
