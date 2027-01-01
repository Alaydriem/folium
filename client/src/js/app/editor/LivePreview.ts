import { syntaxTree } from "@codemirror/language";
import { StateEffect, type Extension } from "@codemirror/state";
import {
    Decoration,
    EditorView,
    ViewPlugin,
    type DecorationSet,
    type ViewUpdate,
} from "@codemirror/view";
import type { HtmlBlocks } from "../html/HtmlBlocks";
import type { LinkCache } from "./LinkCache";
import type { MediaSource } from "./MediaSource";
import { PreviewBuilder } from "./PreviewBuilder";
import type { TableBlocks } from "./TableBlocks";

/** Live formatting of the text that is on the screen. */
export class LivePreview {
    // Sent when something outside the text changes how it looks, such as a resolved link.
    static readonly redraw = StateEffect.define<null>();

    static extension(
        links: LinkCache,
        media: MediaSource | null,
        tables: TableBlocks | null,
        showMarks: () => boolean,
        // See `PreviewBuilder`.
        written: ((from: number, to: number) => boolean) | null = null,
        // Null for a text that is only read.
        html: HtmlBlocks | null = null,
    ): Extension {
        const plugin = ViewPlugin.define(
            (view) => {
                const build = (of: EditorView) =>
                    new PreviewBuilder(
                        of,
                        links,
                        media,
                        tables,
                        showMarks(),
                        written,
                        html,
                    ).build();
                let built = build(view);
                return {
                    get decorations(): DecorationSet {
                        return built.all;
                    },
                    get atomic(): DecorationSet {
                        return built.atomic;
                    },
                    update(update: ViewUpdate) {
                        const redrawn = update.transactions.some((transaction) =>
                            transaction.effects.some((effect) => effect.is(LivePreview.redraw)),
                        );
                        if (
                            redrawn ||
                            update.docChanged ||
                            update.selectionSet ||
                            update.focusChanged ||
                            update.viewportChanged ||
                            tables?.textShown(update.startState) !==
                                tables?.textShown(update.state) ||
                            html?.textShown(update.startState) !== html?.textShown(update.state) ||
                            syntaxTree(update.startState) !== syntaxTree(update.state)
                        ) {
                            built = build(update.view);
                        }
                    },
                };
            },
            { decorations: (value) => value.decorations },
        );
        return [
            plugin,
            EditorView.atomicRanges.of((view) => view.plugin(plugin)?.atomic ?? Decoration.none),
        ];
    }
}
