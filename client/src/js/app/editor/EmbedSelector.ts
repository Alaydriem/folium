import { isolateHistory } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { mount, unmount } from "svelte";
import RemoveButton from "../../../components/editor/RemoveButton.svelte";
import { LongPress } from "../overlay/LongPress";
import { EmbedArrow } from "./EmbedArrow";
import { EmbedBlocks } from "./EmbedBlocks";
import type { EditorMenu } from "./EditorMenu";
import type { EmbedFrames } from "./EmbedFrames";
import { EmbedSelection } from "./EmbedSelection";

/** Selects a picture or a page of a note with a click, and removes it from the note. */
export class EmbedSelector {
    // What a drag of a selected picture carries. No file and no text of another program has it.
    static readonly DRAG = "application/x-folium-embed";

    // The pictures and cards that already listen.
    #wired = new WeakSet<HTMLElement>();
    #button: { host: HTMLElement; component: Record<string, unknown> } | null = null;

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
            if (on) host = card.element;
        }
        this.#offer(view, view.state.readOnly ? null : host);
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

    // Moves the selected picture: a line of its own stays one, and a mark stays in running text.
    #drop(view: EditorView, event: DragEvent): boolean {
        if (!EmbedSelector.#carries(event)) return false;
        // The page around the text would take the drop for a file.
        event.stopPropagation();
        const { state } = view;
        const selected = EmbedSelection.at(state);
        if (!selected || state.readOnly) return true;
        const at = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
        const text = state.sliceDoc(selected.from, selected.to);
        let { from, to } = selected;
        let place = at;
        let insert = text;
        let start = 0;
        if (selected.block) {
            const line = state.doc.lineAt(from);
            const target = state.doc.lineAt(at);
            if (target.number === line.number || EmbedBlocks.inCode(state, target.from)) {
                return true;
            }
            const down = target.number > line.number;
            place = down ? target.to : target.from;
            insert = down ? `\n${text}` : `${text}\n`;
            start = down ? 1 : 0;
            if (line.number < state.doc.lines) {
                [from, to] = [line.from, line.to + 1];
            } else {
                [from, to] = [line.from - 1, line.to];
            }
        } else if (at >= from && at <= to) {
            return true;
        }
        const changes = state.changes([
            { from, to },
            { from: place, insert },
        ]);
        const head = changes.mapPos(place, -1) + start;
        view.dispatch({
            changes,
            selection: { anchor: head, head: head + text.length },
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
        const card = this.frames.cards().find((found) => found.element === element);
        if (!card) return;
        const at = this.blocks.pages(view.state, card.target)[card.ordinal];
        if (at === undefined) return;
        const line = view.state.doc.lineAt(at);
        this.#select(view, line.from, line.to);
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
        box.addEventListener("pointerdown", (event) => {
            box.draggable =
                event.pointerType !== "touch" &&
                box.classList.contains("cm-selected") &&
                !view.state.readOnly;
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

    #offer(view: EditorView, host: HTMLElement | null): void {
        const button = this.#button;
        if (button && button.host === host && host.querySelector(":scope > .cm-remove")) return;
        this.#withdraw();
        if (!host) return;
        const component = mount(RemoveButton, {
            target: host,
            props: { onremove: () => void this.remove(view) },
        });
        this.#button = { host, component };
    }

    #withdraw(): void {
        if (this.#button) void unmount(this.#button.component);
        this.#button = null;
    }
}
