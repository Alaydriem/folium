import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

/** How a note looks. Every color, font and size is a token. */
export class EditorLook {
    static extension(): Extension {
        return [EditorLook.#theme(), syntaxHighlighting(EditorLook.#highlight())];
    }

    static #highlight(): HighlightStyle {
        return HighlightStyle.define([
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
    }

    static #theme(): Extension {
        return EditorView.theme(
            {
                "&": { color: "var(--color-ink)", backgroundColor: "transparent" },
                "&.cm-focused": { outline: "none" },
                ".cm-scroller": {
                    overflow: "visible",
                    fontFamily: "var(--font-writer)",
                    fontSize: "var(--type-16)",
                    lineHeight: "var(--leading-28)",
                },
                ".cm-content": { padding: "0", caretColor: "var(--color-accent)" },
                // Hidden marks leave empty elements, after which `break-spaces` of the editor
                // lets a space start the next line.
                ".cm-content.cm-lineWrapping": { whiteSpace: "pre-wrap" },
                ".cm-line": { padding: "0" },
                ".cm-cursor": { borderLeftColor: "var(--color-accent)" },
                "&.cm-embed-chosen .cm-cursorLayer": { display: "none" },
                "&.cm-inside-run .cm-cursor": {
                    borderLeftColor: "var(--color-plum)",
                    borderLeftWidth: "var(--size-2)",
                },
                // The long selector wins over the colour of the editor itself.
                "& .cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground":
                    {
                        background: "color-mix(in srgb, var(--color-accent) 32%, transparent)",
                    },
                // The dark letters of the page selection do not show on this background.
                ".cm-line::selection, .cm-line ::selection": { color: "currentColor" },
                ".cm-blank": { lineHeight: "var(--size-22)" },
                ".cm-blank-tasks": { lineHeight: "var(--size-4)" },
                ".cm-embed-source": { lineHeight: "var(--size-4)", fontSize: "var(--size-4)" },
                ".cm-typed-link": { color: "var(--color-accent)" },
                ".cm-mark": { color: "var(--color-quiet)" },
                ".cm-stage": { color: "var(--color-quiet)" },
                ".cm-h": {
                    color: "var(--color-ink)",
                    fontWeight: "700",
                    letterSpacing: "var(--tracking-section)",
                },
                ".cm-h1": { fontSize: "var(--type-24)", lineHeight: "var(--leading-32)" },
                ".cm-h2": { fontSize: "var(--type-21)", lineHeight: "var(--leading-29)" },
                ".cm-h3": { fontSize: "var(--type-17)", lineHeight: "var(--leading-28)" },
                ".cm-link": {
                    textDecoration: "underline var(--size-1) var(--color-accent)",
                    textUnderlinePosition: "from-font",
                    cursor: "pointer",
                },
                ".cm-link-missing": {
                    textDecorationStyle: "dashed",
                    textUnderlineOffset: "var(--size-4)",
                },
                ".cm-inline-code": {
                    color: "var(--color-sun)",
                    fontFamily: "var(--font-mono)",
                    fontSize: "var(--type-14)",
                },
                ".cm-codeblock": {
                    fontFamily: "var(--font-mono)",
                    fontSize: "var(--type-13)",
                    lineHeight: "var(--leading-22)",
                    backgroundColor: "var(--color-base)",
                    padding: "0 var(--size-18)",
                },
                ".cm-codeblock-first": {
                    borderRadius: "var(--radius-card) var(--radius-card) 0 0",
                },
                ".cm-codeblock-last": {
                    borderRadius: "0 0 var(--radius-card) var(--radius-card)",
                },
                // The bar of a callout is drawn beside the text, over all its lines.
                ".cm-quote": {
                    position: "relative",
                    paddingLeft: "var(--size-20)",
                    color: "var(--color-soft)",
                    fontSize: "var(--type-15)",
                    lineHeight: "var(--leading-25)",
                },
                ".cm-quote::before": {
                    content: '""',
                    position: "absolute",
                    top: "0",
                    bottom: "0",
                    left: "0",
                    width: "var(--size-3)",
                    backgroundColor: "var(--color-sun)",
                },
                ".cm-quote-first::before": {
                    borderRadius: "var(--size-3) var(--size-3) 0 0",
                },
                ".cm-quote-last::before": {
                    borderRadius: "0 0 var(--size-3) var(--size-3)",
                },
                ".cm-callout-head": { color: "var(--color-ink)", fontWeight: "700" },
                // The mark of a list item has one width, and the wrapped lines start after it.
                ".cm-list-line": {
                    paddingLeft: "calc(var(--list-indent) + var(--list-mark))",
                    textIndent: "calc(-1 * (var(--list-indent) + var(--list-mark)))",
                },
                ".cm-list-line *": { textIndent: "0" },
                ".cm-list-task": { "--list-mark": "var(--size-26)" },
                ".cm-list-bullet": { "--list-mark": "var(--size-18)" },
                ".cm-list-number": { "--list-mark": "var(--size-26)" },
                ".cm-list-indent": {
                    display: "inline-block",
                    width: "var(--list-indent)",
                    overflow: "hidden",
                    whiteSpace: "pre",
                    verticalAlign: "bottom",
                },
                ".cm-number": { display: "inline-block", minWidth: "var(--size-26)" },
                ".cm-bullet": {
                    color: "var(--color-quiet)",
                    display: "inline-block",
                    width: "var(--size-18)",
                },
                ".cm-task-line": {
                    paddingTop: "var(--size-3)",
                    paddingBottom: "var(--size-3)",
                },
                ".cm-task-done": { color: "var(--color-quiet)" },
                ".cm-task-words": { textDecoration: "line-through" },
                ".cm-task": {
                    appearance: "none",
                    position: "relative",
                    width: "var(--size-18)",
                    height: "var(--size-18)",
                    margin: "0 var(--size-8) 0 0",
                    border: "var(--size-2) solid var(--color-quiet)",
                    borderRadius: "var(--radius-round)",
                    verticalAlign: "text-bottom",
                    cursor: "pointer",
                },
                ".cm-task:checked": {
                    borderColor: "var(--color-accent)",
                    backgroundColor: "var(--color-accent)",
                },
                ".cm-task:checked::after": {
                    content: '""',
                    position: "absolute",
                    top: "var(--size-2)",
                    left: "var(--size-5)",
                    width: "var(--size-4)",
                    height: "var(--size-8)",
                    border: "solid var(--color-on-accent)",
                    borderWidth: "0 var(--size-2) var(--size-2) 0",
                    transform: "rotate(45deg)",
                },
                ".cm-rule": {
                    display: "inline-block",
                    width: "100%",
                    verticalAlign: "middle",
                    borderTop: "var(--line-width) solid var(--color-hair)",
                },
                ".cm-table-line": {
                    padding: "var(--size-4) var(--size-18)",
                    backgroundColor: "var(--color-base)",
                    color: "var(--color-soft)",
                    fontSize: "var(--type-14)",
                    lineHeight: "var(--leading-28)",
                },
                ".cm-table-divider-line": {
                    lineHeight: "var(--size-1)",
                    fontSize: "var(--size-1)",
                    backgroundColor: "var(--color-base)",
                },
                ".cm-table-first": {
                    borderRadius: "var(--radius-card) var(--radius-card) 0 0",
                },
                ".cm-table-last": {
                    borderRadius: "0 0 var(--radius-card) var(--radius-card)",
                },
                ".cm-table-odd": { backgroundColor: "var(--color-surface)" },
                ".cm-table-row": {
                    display: "inline-grid",
                    gridAutoFlow: "column",
                    gridAutoColumns: "minmax(0, 1fr)",
                    columnGap: "var(--size-16)",
                    width: "100%",
                    verticalAlign: "top",
                },
                ".cm-table-row > :first-child": { color: "var(--color-ink)" },
                ".cm-table-head, .cm-table-head > :first-child": {
                    color: "var(--color-quiet)",
                    fontSize: "var(--type-12)",
                    fontWeight: "700",
                },
                ".cm-table-source": {
                    fontFamily: "var(--font-mono)",
                    fontSize: "var(--type-13)",
                },
                ".cm-strong": { fontWeight: "700" },
                ".cm-em": { fontStyle: "italic" },
                ".cm-strike": { textDecoration: "line-through" },
                ".cm-embed": { padding: "var(--size-8) 0" },
                ".cm-embed .cm-image": { display: "block", width: "fit-content" },
                ".cm-image": { display: "inline-block", maxWidth: "100%", position: "relative" },
                ".cm-image.cm-selected img, .cm-image.cm-selected .cm-image-failed": {
                    outline: "var(--focus-ring)",
                },
                ".cm-image img": {
                    display: "block",
                    maxWidth: "100%",
                    borderRadius: "var(--radius-card)",
                },
                ".cm-caption": {
                    color: "var(--color-quiet)",
                    fontSize: "var(--type-12)",
                    lineHeight: "var(--leading-18)",
                    paddingTop: "var(--size-7)",
                },
                ".cm-image-failed": {
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: "var(--size-10)",
                    color: "var(--color-quiet)",
                    fontSize: "var(--type-13)",
                },
                ".cm-image-address": { overflowWrap: "anywhere" },
                ".cm-image-failed button": {
                    font: "inherit",
                    color: "var(--color-ink)",
                    background: "var(--color-lift)",
                    border: "0",
                    borderRadius: "var(--radius-round)",
                    padding: "0 var(--size-12)",
                    cursor: "pointer",
                },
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
                // The same words elsewhere in the note, while one of them is selected.
                ".cm-selectionMatch": { backgroundColor: "var(--color-hair)" },
                ".cm-searchMatch-selected": {
                    outline: "var(--line-width) solid var(--color-accent)",
                },
            },
            { dark: true },
        );
    }
}
