import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { CodeLook } from "../code/CodeLook";

/** How a note looks. Every color, font and size is a token. */
export class EditorLook {
    static extension(): Extension {
        return [EditorLook.#theme(), CodeLook.colors()];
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
                // With no least width, a wide table would widen the note with it.
                ".cm-content": { padding: "0", minWidth: "0", caretColor: "var(--color-accent)" },
                // Hidden marks leave empty elements, after which `break-spaces` of the editor
                // lets a space start the next line.
                ".cm-content.cm-lineWrapping": { whiteSpace: "pre-wrap" },
                ".cm-line": { padding: "0" },
                "&.cm-embed-chosen .cm-cursorLayer": { display: "none" },
                "&.cm-inside-run .cm-cursor": {
                    borderLeftColor: "var(--color-plum)",
                    borderLeftWidth: "var(--size-2)",
                },
                ".cm-blank": { lineHeight: "var(--size-22)" },
                ".cm-blank-tasks": { lineHeight: "var(--size-4)" },
                ".cm-embed-source": { lineHeight: "var(--size-4)", fontSize: "var(--size-4)" },
                ".cm-typed-link": { color: "var(--color-accent)" },
                ".cm-mark": { color: "var(--color-quiet)" },
                ".cm-placeholder": { color: "var(--color-quiet)" },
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
                    color: "var(--color-quiet)",
                    textDecoration: "underline var(--size-1) var(--color-quiet)",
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
                    position: "relative",
                    padding: "0 var(--size-18)",
                },
                // The editor draws the selection in a layer under the text, at -1. The ground of
                // a block lies under that layer, so that the selection shows on it.
                ".cm-codeblock::after": {
                    content: '""',
                    position: "absolute",
                    inset: "0",
                    zIndex: "-2",
                    borderRadius: "inherit",
                    backgroundColor: "var(--color-base)",
                },
                // The corners are as high as the edge of a block, so that they fit in it.
                ".cm-codeblock-first": {
                    borderRadius: "var(--size-10) var(--size-10) 0 0",
                },
                ".cm-codeblock-fenced": {
                    paddingTop: "var(--size-10)",
                    paddingBottom: "var(--size-4)",
                },
                // The marks are hidden, so the same narrow room is above and below the code.
                ".cm-codeblock-edge": {
                    paddingTop: "0",
                    paddingBottom: "0",
                    fontSize: "var(--size-4)",
                    lineHeight: "var(--size-10)",
                },
                ".cm-code-language": { color: "var(--color-quiet)" },
                ".cm-code-tools": {
                    position: "absolute",
                    // The middle of the first line with words, also when that is code.
                    top: "calc(var(--size-10) + var(--leading-22) / 2)",
                    zIndex: "var(--layer-handle)",
                    right: "var(--size-13)",
                    transform: "translateY(-50%)",
                    display: "flex",
                    alignItems: "center",
                    visibility: "hidden",
                    borderRadius: "var(--radius-control)",
                    backgroundColor: "var(--color-base)",
                    fontFamily: "var(--font-writer)",
                    whiteSpace: "nowrap",
                    textIndent: "0",
                    userSelect: "none",
                },
                ".cm-code-tools-on, .cm-code-tools:focus-within": { visibility: "visible" },
                "@media (hover: hover)": {
                    ".cm-code-tools-over": { visibility: "visible" },
                },
                ".cm-code-tools button": {
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minWidth: "var(--size-28)",
                    height: "var(--size-28)",
                    margin: "0",
                    padding: "0 var(--size-6)",
                    border: "0",
                    borderRadius: "var(--radius-control)",
                    background: "transparent",
                    color: "var(--color-soft)",
                    font: "inherit",
                    cursor: "pointer",
                },
                ".cm-code-tools button:hover": { color: "var(--color-ink)" },
                ".cm-code-tools svg": {
                    width: "var(--size-14)",
                    height: "var(--size-14)",
                    fill: "none",
                    stroke: "currentColor",
                    strokeWidth: "13",
                    strokeLinecap: "round",
                    strokeLinejoin: "round",
                },
                // The first line is as high as a control for a finger, which so covers no code.
                "@media (pointer: coarse)": {
                    ".cm-codeblock-fenced": {
                        paddingTop: "var(--size-11)",
                        paddingBottom: "var(--size-11)",
                        fontSize: "var(--type-13)",
                        lineHeight: "var(--leading-22)",
                    },
                    ".cm-code-tools": {
                        top: "calc(var(--size-touch) / 2)",
                        right: "var(--size-6)",
                        // A finger cannot hover, and the room is there anyway.
                        visibility: "visible",
                    },
                    ".cm-code-tools button": {
                        minWidth: "var(--size-touch)",
                        height: "var(--size-touch)",
                        padding: "0 var(--size-11)",
                    },
                    ".cm-code-tools svg": { width: "var(--size-16)", height: "var(--size-16)" },
                },
                ".cm-codeblock-open": { paddingBottom: "var(--size-10)" },
                ".cm-code-tools .cm-code-grip": { cursor: "grab", touchAction: "none" },
                "&.cm-moving, &.cm-moving *": { cursor: "grabbing" },
                // What moves is dimmed, and the place where it goes has a frame of the accent.
                ".cm-move-source, .cm-move-target": {
                    position: "absolute",
                    right: "0",
                    left: "0",
                    zIndex: "var(--layer-handle)",
                    boxSizing: "border-box",
                    border: "var(--size-2) dashed var(--color-accent)",
                    borderRadius: "var(--radius-control)",
                    pointerEvents: "none",
                },
                ".cm-move-source": {
                    borderColor: "var(--color-quiet)",
                    borderRadius: "var(--size-10)",
                    backgroundColor: "color-mix(in srgb, var(--color-surface) 60%, transparent)",
                },
                ".cm-move-target": { backgroundColor: "var(--color-accent-wash)" },
                ".cm-move-target.cm-move-line": {
                    borderWidth: "var(--size-2) 0 0",
                    borderRadius: "0",
                    transform: "translateY(-50%)",
                },
                ".cm-move-target[hidden]": { display: "none" },
                ".cm-codeblock-last": {
                    borderRadius: "0 0 var(--size-10) var(--size-10)",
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
                ".cm-table-block": {
                    position: "relative",
                    // The handle of a column and the strip that adds a row lie in this room.
                    padding: "var(--size-24) 0 var(--size-28)",
                    // The words of a table never widen the note.
                    contain: "inline-size",
                },
                // A wide table scrolls here, and never the page.
                ".cm-table-scroll": {
                    overflowX: "auto",
                    borderRadius: "var(--radius-card)",
                    backgroundColor: "var(--color-base)",
                },
                // The editor breaks words anywhere, which would let a column get too narrow.
                ".cm-table": {
                    width: "100%",
                    borderCollapse: "collapse",
                    color: "var(--color-soft)",
                    fontSize: "var(--type-14)",
                    lineHeight: "var(--leading-28)",
                    textAlign: "left",
                    whiteSpace: "normal",
                    wordBreak: "normal",
                    overflowWrap: "normal",
                },
                ".cm-table th, .cm-table td": {
                    padding: "var(--size-7) var(--size-18)",
                    verticalAlign: "top",
                    textAlign: "left",
                    cursor: "text",
                },
                ".cm-table th": {
                    color: "var(--color-quiet)",
                    fontSize: "var(--type-12)",
                    fontWeight: "700",
                },
                ".cm-table th.cm-cell-column": { color: "var(--color-accent)" },
                ".cm-table td:first-child": { color: "var(--color-ink)", fontWeight: "700" },
                ".cm-table tr:nth-child(even) td": { backgroundColor: "var(--color-surface)" },
                ".cm-table .cm-cell-found": { backgroundColor: "var(--color-accent-wash)" },
                // A column is as wide as its longest text on one line, and only longer text wraps.
                ".cm-cell-text, .cm-cell-sizer": {
                    width: "max-content",
                    maxWidth: "calc(var(--size-300) + var(--size-20))",
                    minHeight: "var(--leading-28)",
                    overflowWrap: "break-word",
                },
                // The box of the field lies in the padding of the cell, so that the words do not
                // move. Its line goes around the whole cell, which can be higher than the text.
                ".cm-table .cm-cell-open": { position: "relative" },
                ".cm-table .cm-cell-open::after": {
                    content: '""',
                    position: "absolute",
                    inset: "var(--size-1) var(--size-5)",
                    border: "var(--line-width) solid var(--color-accent)",
                    borderRadius: "var(--radius-control)",
                    pointerEvents: "none",
                },
                ".cm-cell-edit": {
                    position: "relative",
                    margin: "calc(-1 * (var(--size-5) + var(--line-width))) calc(-1 * (var(--size-12) + var(--line-width)))",
                    padding: "var(--size-5) var(--size-12)",
                    border: "var(--line-width) solid transparent",
                    color: "var(--color-ink)",
                },
                ".cm-cell-sizer": {
                    visibility: "hidden",
                    whiteSpace: "pre-wrap",
                    minWidth: "var(--size-26)",
                },
                ".cm-cell-edit textarea, .cm-cell-edit textarea:focus-visible": {
                    position: "absolute",
                    top: "var(--size-5)",
                    left: "var(--size-12)",
                    width: "calc(100% - 2 * var(--size-12))",
                    height: "calc(100% - 2 * var(--size-5))",
                    margin: "0",
                    padding: "0",
                    border: "0",
                    outline: "none",
                    resize: "none",
                    overflow: "hidden",
                    background: "transparent",
                    color: "inherit",
                    caretColor: "var(--color-accent)",
                    font: "inherit",
                    letterSpacing: "inherit",
                    whiteSpace: "pre-wrap",
                    overflowWrap: "break-word",
                },
                ".cm-table-handle, .cm-table-strip": {
                    position: "absolute",
                    zIndex: "var(--layer-handle)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0",
                    padding: "0",
                    border: "0",
                    borderRadius: "var(--radius-panel)",
                    background: "var(--color-group)",
                    color: "var(--color-quiet)",
                    cursor: "pointer",
                },
                ".cm-table-handle[hidden], .cm-table-strip[hidden]": { display: "none" },
                ".cm-table-handle:hover, .cm-table-strip:hover": {
                    background: "var(--color-hair)",
                    color: "var(--color-ink)",
                },
                ".cm-table-handle svg, .cm-table-strip svg": {
                    width: "var(--size-16)",
                    height: "var(--size-16)",
                    fill: "none",
                    stroke: "currentColor",
                    strokeWidth: "13",
                    strokeLinecap: "round",
                    strokeLinejoin: "round",
                },
                // What takes a touch is at least 44 px each way, and reaches into the table
                // where there is no room, so that the page never gets wider.
                ".cm-table-handle::before, .cm-table-strip::before": {
                    content: '""',
                    position: "absolute",
                },
                ".cm-table-column-handle": {
                    top: "0",
                    width: "var(--size-38)",
                    height: "var(--size-20)",
                    transform: "translateX(-50%)",
                },
                ".cm-table-column-handle::before": {
                    inset: "calc(-1 * var(--size-20)) calc(-1 * var(--size-3)) calc(-1 * var(--size-4))",
                },
                ".cm-table-sort": {
                    width: "var(--size-18)",
                    height: "var(--size-24)",
                    transform: "translateY(-50%)",
                    background: "transparent",
                },
                ".cm-table-sort:hover": { background: "transparent" },
                ".cm-table-sort:not([data-order=none])": { color: "var(--color-accent)" },
                ".cm-table-sort svg": { width: "var(--size-14)", height: "var(--size-14)" },
                ".cm-table-sort::before": {
                    inset: "calc(-1 * var(--size-11)) calc(-1 * var(--size-18)) calc(-1 * var(--size-11)) calc(-1 * var(--size-8))",
                },
                ".cm-table-row-handle": {
                    right: "calc(100% + var(--size-6))",
                    width: "var(--size-20)",
                    height: "var(--size-34)",
                    transform: "translateY(-50%)",
                },
                ".cm-table-row-handle::before": {
                    inset: "calc(-1 * var(--size-5)) calc(-1 * var(--size-18)) calc(-1 * var(--size-5)) calc(-1 * var(--size-6))",
                },
                ".cm-table-add-column": {
                    top: "var(--size-24)",
                    bottom: "var(--size-28)",
                    left: "calc(100% + var(--size-8))",
                    width: "var(--size-28)",
                },
                ".cm-table-add-column::before": {
                    inset: "0 0 0 calc(-1 * var(--size-16))",
                },
                ".cm-table-add-row": {
                    bottom: "0",
                    left: "0",
                    right: "0",
                    height: "var(--size-24)",
                },
                ".cm-table-add-row::before": { inset: "0 0 calc(-1 * var(--size-20))" },
                // A narrow note has a narrow edge on both sides.
                "@container folium (max-width: 559.98px)": {
                    ".cm-table-row-handle": { right: "100%", width: "var(--size-18)" },
                    ".cm-table-row-handle::before": {
                        inset: "calc(-1 * var(--size-5)) calc(-1 * var(--size-18)) calc(-1 * var(--size-5)) calc(-1 * var(--size-8))",
                    },
                    ".cm-table-add-column": { left: "100%", width: "var(--size-18)" },
                    ".cm-table-add-column::before": {
                        inset: "0 0 0 calc(-1 * var(--size-26))",
                    },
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
                ...CodeLook.search(),
            },
            { dark: true },
        );
    }
}
