import { syntaxTree } from "@codemirror/language";
import {
    RangeSetBuilder,
    StateEffect,
    StateField,
    type EditorState,
    type Range,
} from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { EmbedLine } from "./EmbedLine";
import { EmbedSelection } from "./EmbedSelection";
import { HtmlCode } from "./HtmlCode";
import { ImageWidget } from "./ImageWidget";
import type { MediaSource } from "./MediaSource";
import { PageWidget } from "./PageWidget";
import { ParsedState } from "./ParsedState";

/**
 * The images and pages under the lines that embed them. A widget always comes after its line, so
 * a cursor that enters the line never makes it again.
 */
export class EmbedBlocks {
    // Sent when an answer about a link arrives, or the answers are forgotten.
    static readonly answered = StateEffect.define<null>();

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
            create: (state) => this.#all(state),
            // Only the changed lines are read again, so that a large note stays fast.
            update: (value, transaction) => {
                const { state, startState } = transaction;
                if (transaction.effects.some((effect) => effect.is(EmbedBlocks.answered))) {
                    return this.#all(state);
                }
                if (!transaction.docChanged) {
                    // The parser got further, so a line that was left out can be judged now.
                    const further = syntaxTree(startState) !== syntaxTree(state);
                    return further ? this.#all(state) : value;
                }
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

    #all(state: EditorState): DecorationSet {
        const builder = new RangeSetBuilder<Decoration>();
        for (let number = 1; number <= state.doc.lines; number += 1) {
            const found = this.#line(state, number);
            if (found) builder.add(found.from, found.to, found.value);
        }
        return builder.finish();
    }

    #line(state: EditorState, number: number): Range<Decoration> | null {
        const line = state.doc.line(number);
        // Most lines hold no link, and are not worth a parse.
        if (!line.text.includes("[")) return null;
        const embed = EmbedLine.parse(line.text);
        if (!embed || EmbedBlocks.inCode(state, line.from)) return null;
        // Nothing stands under a file that is not there: its line shows as it is written.
        if (state.facet(EmbedSelection.gone)(embed.target)) return null;
        const widget =
            embed.kind === "page"
                ? new PageWidget(embed.target, this.pageHeight)
                : new ImageWidget(this.media, embed.target, embed.alt, true);
        return Decoration.widget({ widget, block: true, side: 1 }).range(line.to);
    }

    /** True in code and HTML, and where this is not known yet, so that neither counts as an embed. */
    static inCode(state: EditorState, at: number): boolean {
        const tree = ParsedState.tree(state);
        if (!tree) return true;
        for (let node = tree.resolveInner(at, 1); node.parent; node = node.parent) {
            if (/^(FencedCode|CodeBlock|HTMLBlock)$/.test(node.name)) return true;
        }
        return HtmlCode.holds(state, tree, at);
    }
}
