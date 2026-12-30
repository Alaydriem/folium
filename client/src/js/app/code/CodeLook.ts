import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { countColumn, RangeSetBuilder, type Extension } from "@codemirror/state";
import {
    Decoration,
    EditorView,
    ViewPlugin,
    type DecorationSet,
    type ViewUpdate,
} from "@codemirror/view";
import { tags, type Highlighter } from "@lezer/highlight";

/** How code looks, in a file and in a note. Every color, font and size is a token. */
export class CodeLook {
    /** For the editor of a code file. */
    static extension(): Extension {
        const keys = CodeLook.#keys.module;
        return [
            CodeLook.#theme(),
            CodeLook.highlighters.map((one) => syntaxHighlighting(one)),
            // Only a highlight style that is given as it is brings its rules along.
            keys ? EditorView.styleModule.of(keys) : [],
            CodeLook.#methodMarks(),
            CodeLook.#indents(),
        ];
    }

    /** The colors of code that a note, a file and a card share. */
    static readonly style = HighlightStyle.define([
        { tag: tags.strong, fontWeight: "700" },
        { tag: tags.emphasis, fontStyle: "italic" },
        { tag: tags.strikethrough, textDecoration: "line-through" },
        {
            tag: [tags.keyword, tags.operatorKeyword, tags.modifier],
            color: "var(--color-plum)",
        },
        { tag: [tags.string, tags.special(tags.string)], color: "var(--color-leaf)" },
        { tag: [tags.number, tags.bool, tags.atom], color: "var(--color-sun)" },
        { tag: [tags.comment, tags.meta], color: "var(--color-quiet)" },
        { tag: [tags.typeName, tags.className, tags.tagName], color: "var(--color-water)" },
        { tag: tags.invalid, color: "var(--color-clay)" },
    ]);

    // Names of functions, where they are called or defined. A note does not color them.
    static readonly #names = HighlightStyle.define([
        {
            tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
            color: "var(--color-water)",
        },
    ]);

    static readonly #keys = HighlightStyle.define([
        { tag: tags.propertyName, color: "var(--color-leaf)" },
    ]);

    /** The colors of a code file, in the editor and on a card. */
    static readonly highlighters: readonly Highlighter[] = [
        CodeLook.style,
        CodeLook.#names,
        // The keys of JSON alone: in other languages the same tag is for any property.
        { style: CodeLook.#keys.style, scope: (type) => type.name === "JsonText" },
    ];

    /** The class of the name of a function. */
    static readonly functionName = CodeLook.#names.style([tags.function(tags.propertyName)]) ?? "";

    /**
     * Where the names of methods are. JavaScript gives them the same tag as the keys of an
     * object, so only the tree tells them apart.
     */
    static methods(
        tree: ReturnType<typeof syntaxTree>,
        from = 0,
        to = tree.length,
    ): { from: number; to: number }[] {
        const found: { from: number; to: number }[] = [];
        tree.iterate({
            from,
            to,
            enter: (node) => {
                if (node.name !== "PropertyDefinition") return;
                if (node.node.parent?.name !== "MethodDeclaration") return;
                found.push({ from: node.from, to: node.to });
            },
        });
        return found;
    }

    /** The rules of those colors, for a page part that has no editor. */
    static rules(): string {
        return [CodeLook.style, CodeLook.#names, CodeLook.#keys]
            .map((one) => one.module?.getRules() ?? "")
            .join("\n");
    }

    /** The colors of the words of a language in a note. */
    static colors(): Extension {
        return syntaxHighlighting(CodeLook.style);
    }

    /** The selection, the search and its panel, the same in each editor. */
    static search() {
        return {
            ".cm-cursor": { borderLeftColor: "var(--color-accent)" },
            // The long selector wins over the colour of the editor itself.
            "& .cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground":
                {
                    background: "color-mix(in srgb, var(--color-accent) 32%, transparent)",
                },
            // The dark letters of the page selection do not show on this background.
            ".cm-line::selection, .cm-line ::selection": { color: "currentColor" },
            ".cm-panels": {
                position: "sticky",
                backgroundColor: "var(--color-lift)",
                color: "var(--color-ink)",
                fontFamily: "var(--font-writer)",
                fontSize: "var(--type-14)",
            },
            ".cm-panels input, .cm-panels button": {
                fontFamily: "var(--font-writer)",
                color: "var(--color-ink)",
                backgroundColor: "var(--color-hair)",
                backgroundImage: "none",
                border: "0",
                borderRadius: "var(--radius-row)",
            },
            ".cm-searchMatch": { backgroundColor: "var(--color-accent-wash)" },
            // The same words elsewhere in the text, while one of them is selected.
            ".cm-selectionMatch": { backgroundColor: "var(--color-hair)" },
            ".cm-searchMatch-selected": {
                outline: "var(--line-width) solid var(--color-accent)",
            },
        };
    }

    static #theme(): Extension {
        return EditorView.theme(
            {
                "&": {
                    color: "var(--color-ink)",
                    backgroundColor: "transparent",
                },
                "&.cm-focused": { outline: "none" },
                ".cm-scroller": {
                    overflow: "auto",
                    fontFamily: "var(--font-mono)",
                    fontSize: "var(--type-15)",
                    lineHeight: "var(--size-27)",
                },
                ".cm-content": { padding: "0", caretColor: "var(--color-accent)" },
                ".cm-line": { position: "relative", padding: "0 var(--size-16) 0 0" },
                // The numbers stay while the code scrolls to the side, so they cover it.
                ".cm-gutters": {
                    backgroundColor: "var(--color-surface)",
                    color: "var(--color-quiet)",
                    border: "0",
                },
                ".cm-lineNumbers .cm-gutterElement": {
                    padding: "0 var(--size-20) 0 var(--size-16)",
                    fontSize: "var(--type-13)",
                },
                ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" },
                "&.cm-focused .cm-activeLineGutter": {
                    color: "var(--color-ink)",
                    backgroundColor: "var(--color-lift)",
                    borderRadius: "var(--radius-row) 0 0 var(--radius-row)",
                },
                "&.cm-focused .cm-activeLine::after": {
                    content: '""',
                    position: "absolute",
                    inset: "0",
                    zIndex: "-2",
                    borderRadius: "0 var(--radius-row) var(--radius-row) 0",
                    backgroundColor: "var(--color-lift)",
                },
                // A narrow page wraps long lines, and the next part starts at the indent.
                "@container folium (max-width: 559.98px)": {
                    ".cm-content": {
                        flexShrink: "1",
                        minWidth: "0",
                        whiteSpace: "break-spaces",
                        wordBreak: "break-word",
                        overflowWrap: "anywhere",
                    },
                    ".cm-line": {
                        paddingLeft: "var(--code-indent, 0px)",
                        textIndent: "calc(-1 * var(--code-indent, 0px))",
                    },
                },
                ...CodeLook.search(),
            },
            { dark: true },
        );
    }

    static #methodMarks(): Extension {
        const name = Decoration.mark({ class: CodeLook.functionName });
        const marks = (view: EditorView): DecorationSet => {
            const tree = syntaxTree(view.state);
            const found = view.visibleRanges.flatMap(({ from, to }) =>
                CodeLook.methods(tree, from, to),
            );
            return Decoration.set(
                found.map(({ from, to }) => name.range(from, to)),
                true,
            );
        };
        return ViewPlugin.define(
            (view) => {
                const plugin = {
                    decorations: marks(view),
                    update(update: ViewUpdate) {
                        // The language comes after the text, and the tree grows as it is read.
                        const read = syntaxTree(update.startState) !== syntaxTree(update.state);
                        if (read || update.docChanged || update.viewportChanged) {
                            plugin.decorations = marks(update.view);
                        }
                    },
                };
                return plugin;
            },
            { decorations: (plugin) => plugin.decorations },
        );
    }

    // Each indented line tells how wide its indent is, for where its wrapped parts start.
    static #indents(): Extension {
        const marks = (view: EditorView): DecorationSet => {
            const builder = new RangeSetBuilder<Decoration>();
            for (const { from, to } of view.visibleRanges) {
                for (let at = from; at <= to;) {
                    const line = view.state.doc.lineAt(at);
                    const indent = /^[ \t]*/.exec(line.text)![0];
                    if (indent) {
                        const columns = countColumn(indent, view.state.tabSize);
                        const style = `--code-indent: ${columns}ch`;
                        builder.add(
                            line.from,
                            line.from,
                            Decoration.line({ attributes: { style } }),
                        );
                    }
                    at = line.to + 1;
                }
            }
            return builder.finish();
        };
        return ViewPlugin.define(
            (view) => {
                const plugin = {
                    decorations: marks(view),
                    update(update: { docChanged: boolean; viewportChanged: boolean }) {
                        if (update.docChanged || update.viewportChanged) {
                            plugin.decorations = marks(view);
                        }
                    },
                };
                return plugin;
            },
            { decorations: (plugin) => plugin.decorations },
        );
    }
}
