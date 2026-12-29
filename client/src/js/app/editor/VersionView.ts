import { EditorState, Prec, Text, type Range } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import type { VersionPart } from "../../bindings";
import type { Api } from "../services/Api";
import { EditorLook } from "./EditorLook";
import { LinkCache } from "./LinkCache";
import { LivePreview } from "./LivePreview";
import { NoteMarkdown } from "./NoteMarkdown";

/** The text of one version, which cannot be edited, with marks for what it changed. */
export class VersionView {
    private static readonly ADDED = Decoration.mark({
        tagName: "ins",
        class: "cm-version-added",
    });
    private static readonly REMOVED = Decoration.mark({
        tagName: "del",
        class: "cm-version-removed",
    });

    // For the first letter of added words that would touch the removed words before them.
    private static readonly GAP = Decoration.mark({ class: "cm-version-gap" });

    private readonly view: EditorView;
    private destroyed = false;

    constructor(parent: HTMLElement, api: Api, repoId: string, path: string, parts: VersionPart[]) {
        let text = "";
        const marks: Range<Decoration>[] = [];
        // True after removed words that end in no white space.
        let touching = false;
        for (const part of parts) {
            // The editor counts a line end as one letter.
            let piece = part.text.replaceAll("\r", "");
            if (!text) piece = piece.replace(/^\uFEFF/, "");
            const from = text.length;
            text += piece;
            if (!piece) continue;
            // Added words that start a new line or with a space stand apart already.
            if (part.change === "Added" && touching && /^\S/u.test(piece)) {
                const first = String.fromCodePoint(piece.codePointAt(0)!);
                marks.push(VersionView.GAP.range(from, from + first.length));
            }
            touching = part.change === "Removed" && /\S$/u.test(piece);
            if (part.change === "Same") continue;
            const mark = part.change === "Added" ? VersionView.ADDED : VersionView.REMOVED;
            marks.push(mark.range(from, text.length));
        }
        const changed = (from: number, to: number) =>
            marks.some((mark) => from < mark.to && mark.from < to);
        const links = new LinkCache(api, repoId, path, () => {
            if (!this.destroyed) this.view.dispatch({ effects: LivePreview.redraw.of(null) });
        });
        this.view = new EditorView({
            parent,
            state: EditorState.create({
                doc: Text.of(text.split("\n")),
                extensions: [
                    EditorState.readOnly.of(true),
                    EditorView.editable.of(false),
                    EditorView.lineWrapping,
                    EditorView.contentAttributes.of({
                        role: "document",
                        "aria-label": "Text of this version",
                    }),
                    NoteMarkdown.extension(),
                    EditorLook.extension(),
                    LivePreview.extension(links, null, null, () => false, changed),
                    // Around all else, so that a whole changed word has one color.
                    Prec.lowest(EditorView.decorations.of(Decoration.set(marks, true))),
                    VersionView.look(),
                ],
            }),
        });
    }

    destroy(): void {
        this.destroyed = true;
        this.view.destroy();
    }

    private static look() {
        return EditorView.theme({
            ".cm-version-added, .cm-version-added *": {
                color: "var(--color-leaf)",
                textDecorationColor: "var(--color-leaf)",
            },
            ".cm-version-added": { textDecoration: "none" },
            ".cm-version-removed, .cm-version-removed *": {
                color: "var(--color-clay)",
                textDecorationColor: "var(--color-clay)",
            },
            ".cm-version-removed": { textDecoration: "line-through" },
            // The quiet color of a missing link would hide that its words changed.
            ".cm-version-added .cm-link-missing": {
                color: "var(--color-leaf)",
                textDecorationColor: "var(--color-leaf)",
            },
            ".cm-version-removed .cm-link-missing": {
                color: "var(--color-clay)",
                textDecorationColor: "var(--color-clay)",
            },
            ".cm-version-gap": { marginLeft: "var(--size-6)" },
        });
    }
}
