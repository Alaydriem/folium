import { isolateHistory } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { Prec, type Extension, type Line } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { mount, unmount } from "svelte";
import EmbedTools from "../../../components/editor/EmbedTools.svelte";
import { LongPress } from "../overlay/LongPress";
import { BlockDrag } from "./BlockDrag";
import { BlockMove } from "./BlockMove";
import { EmbedArrow } from "./EmbedArrow";
import type { EditorMenu } from "./EditorMenu";
import type { EmbedBlocks } from "./EmbedBlocks";
import type { EmbedCardTools } from "./EmbedCardTools";
import type { EmbedFrames } from "./EmbedFrames";
import { EmbedSelection } from "./EmbedSelection";

/** Selects a picture or a page of a note with a click, moves it, and removes it. */
export class EmbedSelector {
    // What a drag of a selected picture carries. No file and no text of another program has it.
    static readonly DRAG = "application/x-folium-embed";

    // The controls would cover a picture that is less wide, so they stand beside it.
    private static readonly SMALL = 200;

    // The pictures and cards that already listen.
    #wired = new WeakSet<HTMLElement>();
    // The picture under the mouse.
    #over: HTMLElement | null = null;
    #tools: { box: HTMLElement; component: Record<string, unknown> } | null = null;

    constructor(
        private readonly blocks: EmbedBlocks,
        private readonly frames: EmbedFrames,
        private readonly menu: EditorMenu,
    ) {}

    extension(): Extension {
        const run = (view: EditorView) => this.remove(view);
        return [
            Prec.highest(
                keymap.of([
                    { key: "Delete", run },
                    { key: "Backspace", run },
                    { key: "ArrowDown", run: (view) => this.#step(view, 1) },
                    { key: "ArrowUp", run: (view) => this.#step(view, -1) },
                ]),
            ),
            Prec.highest(
                EditorView.domEventHandlers({
                    dragover: (event) => EmbedSelector.#carries(event),
                    drop: (event, view) => this.#drop(view, event),
                }),
            ),
            // The caret would show as a stub beside the line that is out of sight.
            EditorView.editorAttributes.compute(
                ["selection", "doc", this.blocks.field()],
                (state) => ({
                    class: EmbedSelection.at(state) ? "cm-embed-chosen" : "",
                }),
            ),
        ];
    }

    /** Draws which one is selected. Call after each change of the view. */
    show(view: EditorView): void {
        const selected = EmbedSelection.at(view.state);
        let host: HTMLElement | null = null;
        for (const box of view.contentDOM.querySelectorAll<HTMLElement>(".cm-image")) {
            this.#wirePicture(view, box);
            const on = selected !== null && this.#is(view, selected, box);
            box.classList.toggle("cm-selected", on);
            if (on) host = box;
        }
        const page = selected?.embed.kind === "page" ? selected : null;
        const ordinal = page ? this.#ordinal(view, page) : -1;
        for (const card of this.frames.cards()) {
            this.#wireCard(view, card.element);
            const on = page?.embed.target === card.target && ordinal === card.ordinal;
            card.element.classList.toggle("cm-selected", on);
        }
        const over = this.#over?.isConnected ? this.#over : null;
        this.#offer(view, view.state.readOnly ? null : (over ?? host));
    }

    /** Takes the selected one out of the note, with its line when it stands alone. */
    remove(view: EditorView): boolean {
        const { state } = view;
        const selected = EmbedSelection.at(state);
        if (!selected || state.readOnly) return false;
        let { from, to } = selected;
        let cursor = from;
        if (selected.block) {
            const line = state.doc.lineAt(from);
            // The line end that goes along is the one after the line, or else the one before.
            if (line.number < state.doc.lines) {
                [from, to] = [line.from, line.to + 1];
            } else {
                [from, to] = [Math.max(0, line.from - 1), line.to];
            }
            cursor = from;
        }
        if (selected.embed.kind === "page") {
            this.frames.removed(selected.embed.target, this.#ordinal(view, selected));
        }
        view.dispatch({
            changes: { from, to },
            selection: { anchor: cursor },
            annotations: isolateHistory.of("full"),
            // Not an edit of text: the marks around it stay as they are.
            userEvent: "remove.embed",
            scrollIntoView: true,
        });
        view.focus();
        return true;
    }

    static #carries(event: DragEvent): boolean {
        if (!event.dataTransfer?.types.includes(EmbedSelector.DRAG)) return false;
        event.preventDefault();
        return true;
    }

    // Moves the selected picture in running text. One on its own line has `BlockDrag`.
    #drop(view: EditorView, event: DragEvent): boolean {
        if (!EmbedSelector.#carries(event)) return false;
        // The page around the text would take the drop for a file.
        event.stopPropagation();
        const { state } = view;
        const selected = EmbedSelection.at(state);
        if (!selected || state.readOnly) return true;
        const at = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
        const { from, to } = selected;
        if (selected.block || (at >= from && at <= to)) return true;
        const insert = state.sliceDoc(from, to);
        const changes = state.changes([
            { from, to },
            { from: at, insert },
        ]);
        const head = changes.mapPos(at, -1);
        view.dispatch({
            changes,
            selection: { anchor: head, head: head + insert.length },
            annotations: isolateHistory.of("full"),
            userEvent: "rearrange.embed",
            scrollIntoView: true,
        });
        view.focus();
        return true;
    }

    #step(view: EditorView, down: 1 | -1): boolean {
        const { state } = view;
        const target = EmbedArrow.target(state, down, (embed, at) => {
            if (state.facet(EmbedSelection.gone)(embed.target)) return false;
            if (embed.kind !== "page") return true;
            const ordinal = this.blocks.pages(state, embed.target).indexOf(at);
            return this.frames
                .cards()
                .some((card) => card.target === embed.target && card.ordinal === ordinal);
        });
        if (!target) return false;
        // A wrapped line is left only from its last row, or its first.
        if (!EmbedSelection.at(state) && !EmbedSelector.onEdgeRow(view, down)) return false;
        view.dispatch({ selection: target, scrollIntoView: true, userEvent: "select" });
        return true;
    }

    /** True when the caret is in the last row of its line that way. */
    static onEdgeRow(view: EditorView, down: 1 | -1): boolean {
        const { head, assoc } = view.state.selection.main;
        const line = view.state.doc.lineAt(head);
        const here = view.coordsAtPos(head, assoc || (head === line.from ? 1 : -1));
        const edge = down > 0 ? view.coordsAtPos(line.to, -1) : view.coordsAtPos(line.from, 1);
        // Without a layout there is only one row.
        if (!here || !edge) return true;
        return Math.abs(here.top - edge.top) <= (here.bottom - here.top) / 2;
    }

    /** What the head of the card of a page offers, or null in a note that is only read. */
    cardTools(view: EditorView, element: HTMLElement): EmbedCardTools | null {
        if (view.state.readOnly) return null;
        return {
            grip: (handle) => BlockDrag.handle(handle, view, () => this.#cardMove(view, element)),
            onremove: () => {
                this.#selectCard(view, element);
                this.remove(view);
            },
        };
    }

    destroy(): void {
        this.#withdraw();
    }

    // Which of the pages with this file it is, counted from the top of the note.
    #ordinal(view: EditorView, selected: EmbedSelection): number {
        return this.blocks.pages(view.state, selected.embed.target).indexOf(selected.to);
    }

    #is(view: EditorView, selected: EmbedSelection, box: HTMLElement): boolean {
        const at = view.posAtDOM(box);
        return box.closest(".cm-embed")
            ? selected.block && at === selected.to
            : !selected.block && at === selected.from;
    }

    #select(view: EditorView, from: number, to: number): void {
        view.dispatch({ selection: { anchor: from, head: to }, userEvent: "select.pointer" });
        view.focus();
    }

    // The place of a picture is read at the time of the click, because edits move it.
    #selectPicture(view: EditorView, box: HTMLElement): void {
        const at = view.posAtDOM(box);
        const line = view.state.doc.lineAt(at);
        if (box.closest(".cm-embed")) return this.#select(view, line.from, line.to);
        for (let node = syntaxTree(view.state).resolveInner(at, 1); node.parent;) {
            if (node.name === "Image") return this.#select(view, node.from, node.to);
            node = node.parent;
        }
    }

    #selectCard(view: EditorView, element: HTMLElement): void {
        const line = this.#cardLine(view, element);
        if (line) this.#select(view, line.from, line.to);
    }

    #cardLine(view: EditorView, element: HTMLElement): Line | null {
        const card = this.frames.cards().find((found) => found.element === element);
        const at = card && this.blocks.pages(view.state, card.target)[card.ordinal];
        return at === undefined ? null : view.state.doc.lineAt(at);
    }

    #cardMove(view: EditorView, element: HTMLElement): BlockMove | null {
        const line = this.#cardLine(view, element);
        return line && BlockMove.embed(view.state, line.number);
    }

    #pictureMove(view: EditorView, box: HTMLElement): BlockMove | null {
        const line = view.state.doc.lineAt(view.posAtDOM(box));
        return BlockMove.embed(view.state, line.number);
    }

    #wirePicture(view: EditorView, box: HTMLElement): void {
        if (this.#wired.has(box)) return;
        this.#wired.add(box);
        box.addEventListener("mousedown", (event) => {
            if (event.button !== 0 || EmbedSelector.#onControl(event)) return;
            // The browser would select the picture itself. A selected one is left to be dragged.
            if (!box.draggable) event.preventDefault();
            this.#selectPicture(view, box);
        });
        // A finger that stays on a picture asks for its menu, so only a mouse or a pen drags.
        const block = box.closest(".cm-embed") !== null;
        box.addEventListener("pointerdown", (event) => {
            const mouse = event.pointerType !== "touch";
            if (block) {
                if (!mouse || event.button !== 0 || EmbedSelector.#onControl(event)) return;
                const move = this.#pictureMove(view, box);
                if (move) BlockDrag.start(view, move, event);
                return;
            }
            box.draggable = mouse && box.classList.contains("cm-selected") && !view.state.readOnly;
        });
        box.addEventListener("dragstart", (event) => {
            const selected = EmbedSelection.at(view.state);
            if (!selected || !box.draggable) return event.preventDefault();
            event.dataTransfer?.setData(EmbedSelector.DRAG, "1");
            event.dataTransfer?.setData(
                "text/plain",
                view.state.sliceDoc(selected.from, selected.to),
            );
        });
        const hover = (over: HTMLElement | null) => (event: PointerEvent) => {
            if (event.pointerType === "touch") return;
            this.#over = over;
            this.show(view);
        };
        box.addEventListener("pointerenter", hover(box));
        box.addEventListener("pointerleave", hover(null));
        this.#wireMenu(view, box, () => this.#selectPicture(view, box));
    }

    #wireCard(view: EditorView, element: HTMLElement): void {
        if (this.#wired.has(element)) return;
        this.#wired.add(element);
        // The focus stays in the editor, which takes the Delete key.
        element.addEventListener("mousedown", (event) => {
            if (!EmbedSelector.#onControl(event)) event.preventDefault();
        });
        // A click and not a press, so that a finger can scroll the note over a page.
        element.addEventListener("click", (event) => {
            if (!EmbedSelector.#onControl(event)) this.#selectCard(view, element);
        });
        this.#wireMenu(view, element, () => this.#selectCard(view, element));
    }

    #wireMenu(view: EditorView, element: HTMLElement, select: () => void): void {
        const open = (event: MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();
            select();
            const remove = view.state.readOnly ? null : () => void this.remove(view);
            this.menu.openEmbed(view, event, remove);
        };
        // The press answers a held finger, also where the webview gives no menu event.
        new LongPress(element, open);
        element.addEventListener("contextmenu", open);
    }

    // The buttons and the height handle do their own work. The cover of a page is no control.
    static #onControl(event: Event): boolean {
        return !!(event.target as Element).closest("button:not(.cover)");
    }

    #offer(view: EditorView, box: HTMLElement | null): void {
        const tools = this.#tools;
        if (tools && tools.box === box && box.querySelector(":scope > .cm-embed-tools")) return;
        this.#withdraw();
        if (!box) return;
        const grip = (element: HTMLElement) =>
            BlockDrag.handle(element, view, () => this.#pictureMove(view, box));
        const component = mount(EmbedTools, {
            target: box,
            props: {
                grip: box.closest(".cm-embed") ? grip : undefined,
                beside: box.clientWidth < EmbedSelector.SMALL,
                onremove: () => {
                    this.#selectPicture(view, box);
                    this.remove(view);
                },
            },
        });
        this.#tools = { box, component };
    }

    #withdraw(): void {
        if (this.#tools) void unmount(this.#tools.component);
        this.#tools = null;
    }
}
