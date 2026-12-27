import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder, StateField, type EditorState, type Range } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { EmbedLine } from "./EmbedLine";
import { ImageWidget } from "./ImageWidget";
import type { MediaSource } from "./MediaSource";
import { PageWidget } from "./PageWidget";

/**
 * The images and pages under the lines that embed them. A widget always comes after its line, so
 * a cursor that enters the line never makes it again.
 */
export class EmbedBlocks {
    #field: StateField<DecorationSet> | null = null;

    constructor(
        private readonly media: MediaSource,
        private readonly pageHeight: (target: string) => number,
    ) {}

    /** Where the pages of this file are, from the top: the end of the line of each. */
    pages(state: EditorState, target: string): number[] {
        const found: number[] = [];
        for (const at = state.field(this.field()).iter(); at.value; at.next()) {
            const { widget } = at.value.spec;
            if (widget instanceof PageWidget && widget.target === target) found.push(at.from);
        }
        return found;
    }

    field(): StateField<DecorationSet> {
        return (this.#field ??= this.#define());
    }

    #define(): StateField<DecorationSet> {
        return StateField.define<DecorationSet>({
            create: (state) => {
                const builder = new RangeSetBuilder<Decoration>();
                for (let number = 1; number <= state.doc.lines; number += 1) {
                    const found = this.#line(state, number);
                    if (found) builder.add(found.from, found.to, found.value);
                }
                return builder.finish();
            },
            // Only the changed lines are read again, so that a large note stays fast.
            update: (value, transaction) => {
                if (!transaction.docChanged) return value;
                const { state } = transaction;
                let next = value.map(transaction.changes);
                transaction.changes.iterChangedRanges((_a, _b, from, to) => {
                    const first = state.doc.lineAt(from);
                    const last = state.doc.lineAt(to);
                    const add: Range<Decoration>[] = [];
                    for (let number = first.number; number <= last.number; number += 1) {
                        const found = this.#line(state, number);
                        if (found) add.push(found);
                    }
                    next = next.update({
                        filterFrom: first.from,
                        filterTo: last.to,
                        filter: () => false,
                        add,
                    });
                });
                return next;
            },
            provide: (field) => EditorView.decorations.from(field),
        });
    }

    #line(state: EditorState, number: number): Range<Decoration> | null {
        const line = state.doc.line(number);
        // Most lines hold no link, and are not worth a parse.
        if (!line.text.includes("[")) return null;
        const embed = EmbedLine.parse(line.text);
        if (!embed || EmbedBlocks.inCode(state, line.from)) return null;
        const widget =
            embed.kind === "page"
                ? new PageWidget(embed.target, this.pageHeight)
                : new ImageWidget(this.media, embed.target, embed.alt, true);
        return Decoration.widget({ widget, block: true, side: 1 }).range(line.to);
    }

    static inCode(state: EditorState, at: number): boolean {
        for (let node = syntaxTree(state).resolveInner(at, 1); node.parent; node = node.parent) {
            if (node.name === "FencedCode" || node.name === "CodeBlock") return true;
        }
        return false;
    }
}
