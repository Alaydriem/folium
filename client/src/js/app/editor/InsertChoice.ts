import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ChangeSet, EditorState, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { PickerChoice } from "../search/PickerChoice";
import { EmbedPlace } from "./EmbedPlace";
import { LinkAt } from "./LinkAt";
import { LinkFormat } from "./LinkFormat";
import { LinkPicker } from "./LinkPicker";
import { ParsedState } from "./ParsedState";

type Range = { from: number; to: number };

// Where a choice goes. `words` are those that the link shall read as.
export type Place = Range & { words?: string; ownLine?: boolean };

/** Writes what was taken in the picker into the note. */
export class InsertChoice {
    // The filter for hidden marks leaves such an edit as it is.
    private static readonly AS_WRITTEN = "input.complete";

    // Where a choice goes now. The editor maps this place through every change of the text.
    static cursor(state: EditorState): Range {
        const { from, to } = state.selection.main;
        return { from, to };
    }

    // As `cursor`, but from the `[[` before it to the `]]` after it, when there is such a text.
    static typed(state: EditorState): Range {
        const found = LinkPicker.typed(state);
        if (!found) return InsertChoice.cursor(state);
        const head = state.selection.main.head;
        const closed = state.sliceDoc(head, head + 2) === "]]";
        return { from: found.from, to: closed ? head + 2 : head };
    }

    // The words that the picker starts with: those chosen on one line.
    static chosen(state: EditorState): string {
        return LinkFormat.words(state)?.text ?? "";
    }

    // Whether the selection is in a table or takes a part of one.
    static touchesTable(state: EditorState): boolean {
        const { from, to, empty } = state.selection.main;
        if (empty) return InsertChoice.inTable(state, from);
        let found = false;
        ParsedState.tree(state)?.iterate({
            from,
            to,
            enter: (node) => {
                if (node.name === "Table" && node.from < to && node.to > from) found = true;
            },
        });
        return found;
    }

    // The link of a choice, which reads as `words` where some are given. Null for a hit with none.
    static link(choice: PickerChoice, words?: string): string | null {
        const plain = choice.kind === "new" ? `[[${choice.name}]]` : (choice.hit.insert ?? null);
        return plain && words ? InsertChoice.reading(plain, words) : plain;
    }

    // As a note does it, for chosen text in a field with no editor: the text that takes its place,
    // with the chosen words as those of the link. Null where the text cannot be the words of one.
    static over(chosen: string, choice: PickerChoice): string | null {
        const state = EditorState.create({
            doc: chosen,
            selection: { anchor: 0, head: chosen.length },
            extensions: markdown({ base: markdownLanguage }),
        });
        const words = LinkFormat.words(state);
        const link = words?.text ? InsertChoice.link(choice, words.text) : null;
        return link && chosen.slice(0, words!.from) + link + chosen.slice(words!.to);
    }

    // Where a choice goes. A link takes the place of chosen words and keeps them. An embed, and
    // a link for text that cannot be its words, goes after the selection. Nothing goes inside a
    // link.
    static target(state: EditorState, choice: PickerChoice): Place {
        const { from, to, empty } = state.selection.main;
        const embeds = choice.kind === "hit" && choice.embed && !InsertChoice.inTable(state, from);
        if (!empty && !embeds) {
            const words = LinkFormat.words(state);
            if (words?.text) return { from: words.from, to: words.to, words: words.text };
        }
        const link = LinkAt.find(state, to);
        if (link && link.from < to && to < link.to) {
            // An embed goes under the line by itself.
            const at = embeds ? to : link.to;
            return { from: at, to: at };
        }
        return { from: to, to };
    }

    // The start of a new line under all the text.
    static end(state: EditorState): Place {
        const at = state.doc.length;
        return { from: at, to: at, ownLine: true };
    }

    // Nothing embeds in a table.
    static inTable(state: EditorState, at: number): boolean {
        const tree = ParsedState.tree(state);
        for (let node = tree?.resolveInner(at, -1); node?.parent; node = node.parent) {
            if (node.name === "Table") return true;
        }
        return false;
    }

    // `stay` leaves the cursor where the person put it meanwhile.
    static write(
        view: EditorView,
        at: Place,
        choice: PickerChoice,
        words = at.words,
        stay = false,
    ): void {
        const { state } = view;
        const link = InsertChoice.link(choice, words);
        if (!link) return;
        const embeds =
            choice.kind === "hit" && choice.embed && !InsertChoice.inTable(state, at.from);
        const insert = embeds ? `!${link}` : link;
        // A link beside an embed would turn it back into text.
        const beside = at.from === at.to && EmbedPlace.isEmbed(state, at.from);
        const apart = embeds || at.ownLine || beside;
        const spec =
            apart &&
            EmbedPlace.changes(state, { ...at, ownLine: true }, [{ path: "", insert, embeds }]);
        if (embeds && spec) {
            view.dispatch(InsertChoice.below(state, spec));
            return;
        }
        const written = spec || {
            changes: { from: at.from, to: at.to, insert },
            selection: { anchor: at.from + insert.length },
            userEvent: InsertChoice.AS_WRITTEN,
        };
        if (!stay) return view.dispatch({ ...written, scrollIntoView: true });
        view.dispatch({ changes: written.changes, userEvent: written.userEvent });
    }

    // The link with these words, when it would not read so by itself.
    private static reading(link: string, words: string): string {
        const wiki = /^\[\[([^\[\]|]+)\]\]$/.exec(link);
        if (!wiki) return link;
        const [, target] = wiki;
        const shown = target.slice(target.lastIndexOf("/") + 1);
        return shown === words ? link : `[[${target}|${words}]]`;
    }

    // The cursor goes to the empty line under the embed, which is made when there is none.
    private static below(state: EditorState, spec: TransactionSpec): TransactionSpec {
        const placed = state.update(spec);
        const end = placed.state.selection.main.head;
        const { doc } = placed.state;
        const number = doc.lineAt(end).number + 1;
        const there = number <= doc.lines && !doc.line(number).text;
        const added = ChangeSet.of(there ? [] : { from: end, insert: "\n" }, doc.length);
        return {
            changes: placed.changes.compose(added),
            selection: { anchor: end + 1 },
            userEvent: InsertChoice.AS_WRITTEN,
            // The top of what was put in shows, not only the cursor under it.
            effects: EditorView.scrollIntoView(doc.lineAt(end).from, { y: "start" }),
        };
    }
}
