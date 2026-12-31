import type { EditorState } from "@codemirror/state";
import type { GlyphName } from "../../../components/look/parts/GlyphName";
import type { ChosenCell } from "./ChosenCell";
import type { FormatTool } from "./FormatTool";
import { InlineFormat } from "./InlineFormat";
import type { InlineKind } from "./InlineKind";
import type { LineKind } from "./LineKind";
import { LineStyle } from "./LineStyle";
import { LinkFormat } from "./LinkFormat";

/** The tools for selected text. The floating bar and the bar of a phone show the same ones. */
export class FormatTools {
    static readonly STYLES: { kind: LineKind; label: string; glyph: GlyphName }[] = [
        { kind: "text", label: "Normal text", glyph: "text" },
        { kind: "h1", label: "Heading 1", glyph: "heading" },
        { kind: "h2", label: "Heading 2", glyph: "heading" },
        { kind: "h3", label: "Heading 3", glyph: "heading" },
        { kind: "list", label: "List", glyph: "bullets" },
        { kind: "check", label: "Check box", glyph: "task" },
        { kind: "quote", label: "Quote", glyph: "quote" },
    ];

    static readonly INLINE: InlineKind[] = ["bold", "italic", "strike", "code"];

    static readonly ALL: FormatTool[] = [
        FormatTools.#inline("bold", "Bold", "bold", "B"),
        FormatTools.#inline("italic", "Italic", "italic", "I"),
        FormatTools.#inline("strike", "Strikethrough", "strike", "Shift+X"),
        FormatTools.#inline("code", "Code", "code", "E"),
        {
            label: "Link",
            glyph: "link",
            key: "K",
            can: (state) => LinkFormat.can(state),
            run: (view) => {
                const made = LinkFormat.make(view);
                // The picker of notes reads its keys from the text.
                if (made) view.focus();
                return made;
            },
        },
    ];

    /** The tools for the words of a cell, which can have no line style and no block. */
    static cell({ field, on }: ChosenCell): FormatTool[] {
        return FormatTools.INLINE.map((kind, at) => ({
            ...FormatTools.ALL[at],
            can: () => true,
            active: () => on.includes(kind),
            run: () => {
                field.mark(kind);
                return true;
            },
        }));
    }

    /** The style of the chosen lines, in words. */
    static style(state: EditorState): string {
        const kind = LineStyle.of(state);
        if (kind === "heading") return "Heading";
        return FormatTools.STYLES.find((style) => style.kind === kind)?.label ?? "Mixed";
    }

    static #inline(kind: InlineKind, label: string, glyph: GlyphName, key: string): FormatTool {
        return {
            label,
            glyph,
            key,
            can: (state) => InlineFormat.can(state, kind),
            active: (state) => InlineFormat.active(state, kind),
            run: (view) => InlineFormat.toggle(view, kind),
        };
    }
}
