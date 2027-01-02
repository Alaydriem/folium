import { isolateHistory } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import {
    EditorState,
    Prec,
    StateEffect,
    StateField,
    type Extension,
    type Transaction,
    type TransactionSpec,
} from "@codemirror/state";
import { Decoration, EditorView, keymap, type DecorationSet } from "@codemirror/view";
import { BlockLines } from "../editor/BlockLines";
import { EmbedBlocks } from "../editor/EmbedBlocks";
import type { EditorMenu } from "../editor/EditorMenu";
import { EmbedSelector } from "../editor/EmbedSelector";
import { HtmlBlock } from "./HtmlBlock";
import { HtmlBlockWidget, type HtmlBlockWidgetOwner } from "./HtmlBlockWidget";
import type { HtmlDrawingOwner } from "./HtmlDrawingOwner";

interface HtmlState {
    blocks: HtmlBlock[];
    // Where the block starts that shows as text.
    text: number | null;
    // Raised when a file that a block names is gone or back, so that it is drawn anew.
    answers: number;
    shown: DecorationSet;
}

/** The blocks of HTML of a note, drawn as they read. At most one of them shows its text. */
export class HtmlBlocks implements HtmlBlockWidgetOwner {
    static readonly #asText = StateEffect.define<number>();
    private static readonly TYPED = ["input", "delete", "undo", "redo", "move"];

    readonly #field: StateField<HtmlState> = StateField.define<HtmlState>({
        create: (state) =>
            this.#drawn(state, { blocks: HtmlBlock.all(state), text: null, answers: 0 }),
        update: (value, made) => this.#next(value, made),
        provide: (field) => EditorView.decorations.from(field, (value) => value.shown),
    });

    constructor(
        readonly drawingOwner: (view: EditorView) => HtmlDrawingOwner,
        private readonly menus: EditorMenu,
        // Whether a block shows its text as soon as the caret is at it.
        private readonly showMarks: () => boolean,
    ) {}

    extension(): Extension {
        const remove = (view: EditorView) => this.#remove(view);
        return [
            this.#field,
            Prec.highest(
                keymap.of([
                    { key: "Enter", run: (view) => this.#enter(view) },
                    { key: "Delete", run: remove },
                    { key: "Backspace", run: remove },
                    { key: "ArrowDown", run: (view) => this.#step(view, 1) },
                    { key: "ArrowUp", run: (view) => this.#step(view, -1) },
                ]),
            ),
            EditorState.transactionFilter.of((made) => this.#guarded(made)),
            EditorView.atomicRanges.of((view) => view.state.field(this.#field).shown),
            // The caret would show as a bar beside the block.
            EditorView.editorAttributes.compute(["selection", this.#field], (state) => ({
                class: this.#selected(state) ? "cm-embed-chosen" : "",
            })),
        ];
    }

    /** True where a block is not drawn, so that its text is on the screen. */
    isText(state: EditorState, at: number): boolean {
        const value = state.field(this.#field, false);
        return !value?.blocks.some(
            (block) =>
                block.shows && block.from !== value.text && block.from <= at && at <= block.to,
        );
    }

    /** Which block shows as text on request. */
    textShown(state: EditorState): number | null {
        return state.field(this.#field, false)?.text ?? null;
    }

    /** Shows the text of the block at this place, until the caret leaves it. */
    edit(view: EditorView, from: number): void {
        const block = this.#at(view.state, from);
        if (!block || view.state.readOnly) return;
        this.#open(view, block, block.from);
    }

    press(view: EditorView, dom: HTMLElement, event: MouseEvent): void {
        if (event.button !== 0) return;
        // The browser would move the focus and select the words of the block.
        event.preventDefault();
        if ((event.target as Element).closest("summary, button")) return;
        const block = this.#at(view.state, view.posAtDOM(dom));
        if (!block) return;
        if (!event.shiftKey) return this.#select(view, block);
        const { anchor } = view.state.selection.main;
        const head = anchor <= block.from ? block.to : block.from;
        view.dispatch({ selection: { anchor, head }, userEvent: "select.pointer" });
        view.focus();
    }

    menu(view: EditorView, dom: HTMLElement, event: MouseEvent): void {
        // A held finger keeps the menu of the system.
        if ((event as PointerEvent).pointerType === "touch") return;
        event.preventDefault();
        event.stopPropagation();
        const block = this.#at(view.state, view.posAtDOM(dom));
        if (!block) return;
        const { from, to } = view.state.selection.main;
        if (from > block.from || to < block.to) this.#select(view, block);
        this.menus.openText(view, event);
    }

    // A key beside a block would take all of it, because the caret cannot go into it. So the first
    // one chooses the block, and the next one removes it.
    #guarded(made: Transaction): Transaction | TransactionSpec {
        const { startState: state } = made;
        if (!made.isUserEvent("delete")) return made;
        const { blocks, text } = state.field(this.#field);
        // What is chosen goes, as with any text.
        const chosen = (block: HtmlBlock) =>
            state.selection.ranges.some(({ from, to }) => from < block.to && to > block.from);
        let taken: HtmlBlock | undefined;
        made.changes.iterChangedRanges((from, to) => {
            taken ??= blocks.find(
                (block) =>
                    block.shows &&
                    block.from !== text &&
                    from < block.to &&
                    to > block.from &&
                    !chosen(block),
            );
        });
        if (!taken) return made;
        return {
            selection: { anchor: taken.from, head: taken.to },
            scrollIntoView: true,
            userEvent: "select",
        };
    }

    #next(value: HtmlState, made: Transaction): HtmlState {
        const { state } = made;
        const grown = syntaxTree(made.startState) !== syntaxTree(state);
        const texted = made.effects.find((effect) => effect.is(HtmlBlocks.#asText));
        const answered = made.effects.some((effect) => effect.is(EmbedBlocks.answered));
        if (!made.docChanged && !grown && !made.selection && !texted && !answered) return value;
        const blocks = made.docChanged || grown ? HtmlBlock.all(state, value.blocks) : value.blocks;
        const text = texted ? (texted.value as number) : this.#textAfter(value, blocks, made);
        const answers = value.answers + (answered ? 1 : 0);
        return this.#drawn(state, { blocks, text, answers });
    }

    #textAfter(value: HtmlState, blocks: HtmlBlock[], made: Transaction): number | null {
        const { state } = made;
        const { from, to, head, empty } = state.selection.main;
        // What is found or chosen in a block must be in sight.
        const cut = made.selection && blocks.find((block) => block.cut(from, to));
        if (cut) return cut.from;
        const at = (block: HtmlBlock) => block.from <= head && head <= block.to;
        if (made.selection && empty && this.showMarks() && !state.readOnly) {
            const here = blocks.find(at);
            if (here) return here.from;
        }
        let text = value.text === null ? null : made.changes.mapPos(value.text, -1);
        // A block that the person writes by hand stays text until the caret leaves it.
        const typed = HtmlBlocks.TYPED.some((event) => made.isUserEvent(event));
        if (made.docChanged && typed && empty) {
            made.changes.iterChangedRanges((_a, _b, start, end) => {
                const block = blocks.find((found) => start <= found.to && end >= found.from);
                if (block && at(block)) text = block.from;
            });
        }
        if (text === null) return null;
        const open = text;
        const block = blocks.find((found) => found.from <= open && open <= found.to);
        if (!block) return null;
        // The empty line under it is where its next line is typed.
        const line = state.doc.lineAt(head);
        const under = line.length === 0 && line.from === block.to + 1;
        return at(block) || under ? block.from : null;
    }

    #drawn(state: EditorState, value: Omit<HtmlState, "shown">): HtmlState {
        const { from, to } = state.selection.main;
        const shown = value.blocks
            .filter((block) => block.shows && block.from !== value.text)
            .map((block) => {
                const selected = from === block.from && to === block.to;
                const widget = new HtmlBlockWidget(this, block, selected, value.answers);
                return Decoration.replace({ widget, block: true }).range(block.from, block.to);
            });
        return { ...value, shown: Decoration.set(shown) };
    }

    // The drawn block at a place.
    #at(state: EditorState, at: number): HtmlBlock | undefined {
        const { blocks, text } = state.field(this.#field);
        return blocks.find(
            (block) => block.shows && block.from !== text && block.from <= at && at <= block.to,
        );
    }

    // The block that is chosen: the selection is exactly its text.
    #selected(state: EditorState): HtmlBlock | null {
        const { main, ranges } = state.selection;
        if (main.empty || ranges.length > 1) return null;
        const block = this.#at(state, main.from);
        return block && block.from === main.from && block.to === main.to ? block : null;
    }

    #select(view: EditorView, block: HtmlBlock): void {
        view.dispatch({
            selection: { anchor: block.from, head: block.to },
            userEvent: "select.pointer",
        });
        view.focus();
    }

    #open(view: EditorView, block: HtmlBlock, caret: number): void {
        view.dispatch({
            effects: HtmlBlocks.#asText.of(block.from),
            selection: { anchor: caret },
            scrollIntoView: true,
        });
        view.focus();
    }

    #enter(view: EditorView): boolean {
        const block = this.#selected(view.state);
        if (!block || view.state.readOnly) return false;
        this.#open(view, block, block.from);
        return true;
    }

    #remove(view: EditorView): boolean {
        const { state } = view;
        const block = this.#selected(state);
        if (!block || state.readOnly) return false;
        const first = state.doc.lineAt(block.from).number;
        const changes = BlockLines.out(state, first, state.doc.lineAt(block.to).number);
        view.dispatch({
            changes,
            selection: { anchor: changes.from },
            annotations: isolateHistory.of("full"),
            // Not an edit of text: the marks around it stay as they are.
            userEvent: "remove.html",
            scrollIntoView: true,
        });
        return true;
    }

    // An arrow goes to the block beside the caret, and from a chosen block past it.
    #step(view: EditorView, down: 1 | -1): boolean {
        const { state } = view;
        const { main, ranges } = state.selection;
        const chosen = this.#selected(state);
        if (chosen) {
            const past = down > 0 ? chosen.to + 1 : chosen.from - 1;
            const anchor = Math.max(0, Math.min(past, state.doc.length));
            view.dispatch({ selection: { anchor }, scrollIntoView: true, userEvent: "select" });
            return true;
        }
        if (!main.empty || ranges.length > 1) return false;
        const line = state.doc.lineAt(main.head);
        const edge = down > 0 ? line.to + 1 : line.from - 1;
        const onIt = this.#at(state, main.head);
        // From the far edge of a block the arrow leaves it.
        const near = onIt && main.head === (down > 0 ? onIt.from : onIt.to);
        const block = near ? onIt : this.#at(state, edge);
        if (!block || (onIt && !near)) return false;
        if (!near && !EmbedSelector.onEdgeRow(view, down)) return false;
        if (this.showMarks() && !state.readOnly) {
            this.#open(view, block, down > 0 ? block.from : block.to);
            return true;
        }
        view.dispatch({
            selection: { anchor: block.from, head: block.to },
            scrollIntoView: true,
            userEvent: "select",
        });
        return true;
    }
}
