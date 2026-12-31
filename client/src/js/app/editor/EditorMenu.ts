import type { EditorView } from "@codemirror/view";
import { Menu, MENU_DIVIDER, type MenuEntry, type MenuItem } from "../overlay/Menu";
import { SearchSeeds } from "../../../components/search/SearchSeeds";
import { OutsideFile } from "../outside/OutsideFile";
import type { Overlays } from "../overlay/Overlays";
import type { Api } from "../services/Api";
import type { PickerChip } from "../search/PickerManager";
import { CopyRange } from "./CopyRange";
import { InsertChoice } from "./InsertChoice";
import { LinkAt } from "./LinkAt";
import { LinkFormat } from "./LinkFormat";
import type { LinkOpener } from "./LinkOpener";
import { NewNote } from "./NewNote";
import type { NoteEditorOptions } from "./NoteEditorOptions";
import { ParsedState } from "./ParsedState";
import { PasteHandler } from "./PasteHandler";

/** The right-click menus of a note: one for a link and one for the text. */
export class EditorMenu {
    // What pressed on the text last: a mouse, a finger or a pen.
    #pointer = "";

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly notePath: string,
        private readonly opener: LinkOpener,
        private readonly overlays: () => Overlays | undefined,
        // Opens the picker of links and artifacts over the note, where there is one.
        private readonly picker: () => NoteEditorOptions["openPicker"] = () => undefined,
        // True where the picker takes the place of the `[[` list, as on a phone.
        private readonly atOnce: () => boolean = () => false,
    ) {}

    /** Whether text can move to a new note, which only a notebook can take. */
    get movable(): boolean {
        return !OutsideFile.is(this.repoId);
    }

    pressed(event: PointerEvent): void {
        this.#pointer = event.pointerType;
    }

    open(view: EditorView, event: MouseEvent): boolean {
        const overlays = this.overlays();
        const type = (event as PointerEvent).pointerType;
        // A held finger selects text, so it keeps what the system does. So does a selection
        // handle: Android asks as a mouse would when it is let go, and the handle is not of the
        // page, so the last press on the text is still that of the finger.
        const finger = type === "touch" || (type === "mouse" && this.#pointer === "touch");
        if (!overlays || finger) return false;
        const at = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
        const selected = view.state.selection.main;
        const inSelection = !selected.empty && at >= selected.from && at <= selected.to;
        const link = inSelection ? null : LinkAt.find(view.state, at);
        // Marked as of the menu, so that no `[[` list stands behind it.
        if (!inSelection) {
            view.dispatch({ selection: { anchor: at }, userEvent: "select.pointer.menu" });
        }
        const entries = link ? this.linkEntries(view, link) : this.textEntries(view);
        return overlays.contextMenu.open(event, link?.label ?? "Text", entries) !== null;
    }

    /** The menu of a link in a table, which is not under the pointer as text. */
    openLink(view: EditorView, event: MouseEvent, link: LinkAt): void {
        const entries = this.linkEntries(view, link, true);
        this.overlays()?.contextMenu.open(event, link.label, entries);
    }

    /** A menu with entries of another part of the note, such as a table. */
    openEntries(event: MouseEvent, title: string, entries: MenuEntry[]): void {
        this.overlays()?.contextMenu.open(event, title, entries);
    }

    openText(view: EditorView, event: MouseEvent): void {
        this.overlays()?.contextMenu.open(event, "Text", this.textEntries(view));
    }

    /** The menu of a selected picture or page. `remove` is null where the note is read only. */
    openEmbed(view: EditorView, event: MouseEvent, remove: (() => void) | null): void {
        const entries = this.textEntries(view);
        if (remove) {
            entries.push(MENU_DIVIDER, { label: "Remove from note", icon: "trash", pick: remove });
        }
        this.overlays()?.contextMenu.open(event, "Embed", entries);
    }

    linkEntries(view: EditorView, link: LinkAt, inTable = false): MenuEntry[] {
        const change = (from: number, to: number, insert: string) =>
            view.dispatch({ changes: { from, to, insert }, userEvent: "format" });
        // A bar with no backslash would end the cell of a table.
        const label = inTable ? link.label.replaceAll("|", "\\|") : link.label;
        const entries: MenuEntry[] = [
            {
                label: "Open",
                icon: "note",
                hint: "Ctrl Click",
                pick: () => void this.opener.follow(link, false),
            },
            {
                label: "Open in new tab",
                icon: "tab",
                pick: () => void this.opener.follow(link, true),
            },
            // A phone-size window has no split.
            ...(!this.atOnce() && this.opener.canBeside(link) ? [this.#beside(link)] : []),
            {
                label: "Copy link",
                icon: "link",
                pick: () => void navigator.clipboard.writeText(link.raw),
            },
            MENU_DIVIDER,
            {
                label: "Change where it goes",
                icon: "pencil",
                pick: () => {
                    if (this.atOnce() && this.picker()) return this.#changeOver(view, link);
                    // The list opens on the empty link.
                    view.dispatch({
                        changes: { from: link.from, to: link.to, insert: "[[]]" },
                        selection: { anchor: link.from + 2 },
                        userEvent: "format",
                    });
                    view.focus();
                },
            },
            {
                label: "Remove link, keep text",
                icon: "close",
                pick: () => change(link.from, link.to, label),
            },
        ];
        // The link picker writes into the text of the note, which a table does not show. A file
        // in no notebook has no list of notes, so a change would only take the link away.
        if (!inTable && !OutsideFile.is(this.repoId)) return entries;
        return entries.filter(
            (entry) => !Menu.isItem(entry) || entry.label !== "Change where it goes",
        );
    }

    #beside(link: LinkAt): MenuItem {
        return {
            label: "Open beside",
            icon: "sidebar",
            glyph: "split",
            pick: () => void this.opener.beside(link),
        };
    }

    // The old link stays until another is chosen. It is selected, so that the choice finds it
    // also after the text before it changed.
    #changeOver(view: EditorView, link: LinkAt): void {
        view.dispatch({ selection: { anchor: link.from, head: link.to }, userEvent: "select" });
        // Only words that the link holds itself stay; a name goes with the old link.
        const written = view.state.sliceDoc(link.from, link.to);
        const own = written.startsWith("[[") ? written.includes("|") : written.startsWith("[");
        const words = own && !/[[\]|]/.test(link.label) ? link.label : undefined;
        this.picker()?.("all", link.label, false, { words });
    }

    textEntries(view: EditorView): MenuEntry[] {
        const { from, to, empty } = view.state.selection.main;
        const text = view.state.sliceDoc(from, to);
        const write = async (cut: boolean) => {
            const whole = CopyRange.of(view.state, from, to);
            await navigator.clipboard.writeText(whole.text);
            if (cut) {
                view.dispatch({
                    changes: { from: whole.from, to: whole.to },
                    userEvent: "delete.cut",
                });
            }
        };
        const adding: MenuEntry[] = [
            {
                label: "Paste",
                icon: "paste",
                hint: "Ctrl V",
                disabled: view.state.readOnly,
                pick: () => void PasteHandler.of(view.state)?.fromClipboard(view),
            },
        ];
        // Files go into a notebook, and the picker looks in notebooks.
        if (!view.state.readOnly && !OutsideFile.is(this.repoId)) {
            adding.push(this.#attaching(view));
            if (this.picker()) {
                adding.push(this.#linking(view), this.#showing(view));
            }
        }
        if (empty) return adding;
        return [
            { label: "Cut", icon: "cut", hint: "Ctrl X", pick: () => void write(true) },
            { label: "Copy", icon: "copy", hint: "Ctrl C", pick: () => void write(false) },
            ...adding,
            MENU_DIVIDER,
            {
                label: "Make a link",
                icon: "link",
                hint: "Ctrl K",
                disabled: !LinkFormat.can(view.state),
                pick: () => void LinkFormat.make(view),
            },
            ...(this.movable ? [this.#moving(view, text)] : []),
            {
                label: "Search for this",
                icon: "search",
                disabled: !SearchSeeds.phrase(text),
                pick: () => this.searchFor(view),
            },
        ];
    }

    #moving(view: EditorView, text: string): MenuItem {
        return {
            label: "Move to a new note",
            icon: "note",
            disabled: !text.trim(),
            pick: () => void this.moveOut(view),
        };
    }

    /**
     * The menu of the button that adds to the note. `off` turns all of it off, as for an open
     * cell. `atEnd` writes under all the text, for a note with no cursor placed in it.
     */
    addEntries(view: EditorView, off: boolean, atEnd: boolean): MenuItem[] {
        const none = off || view.state.readOnly;
        const named = (entry: MenuItem, label: string): MenuItem => ({
            ...entry,
            label,
            disabled: none || entry.disabled,
        });
        return [
            named(this.#showing(view, atEnd), "Artifact..."),
            named(this.#linking(view, atEnd), "Link..."),
            named(this.#attaching(view, atEnd), "File from this PC..."),
        ];
    }

    #attaching(view: EditorView, atEnd = false): MenuItem {
        return {
            label: "Attach file...",
            icon: "plus",
            glyph: "attach",
            pick: () => void PasteHandler.of(view.state)?.choose(view, atEnd ? "end" : undefined),
        };
    }

    // Off for a table, which shows no text that the picker could write into.
    #linking(view: EditorView, atEnd = false): MenuItem {
        return {
            label: "Insert a link...",
            icon: "link",
            hint: "Ctrl Shift L",
            disabled: InsertChoice.touchesTable(view.state),
            pick: () => this.#pickFrom("all", atEnd),
        };
    }

    #showing(view: EditorView, atEnd = false): MenuItem {
        return {
            label: "Insert an artifact...",
            icon: "plus",
            glyph: "artifact",
            hint: "Ctrl Shift A",
            disabled: InsertChoice.touchesTable(view.state),
            pick: () => this.#pickFrom("artifacts", atEnd),
        };
    }

    #pickFrom(start: PickerChip, atEnd: boolean): void {
        const open = this.picker();
        if (atEnd) open?.(start, undefined, true);
        else open?.(start);
    }

    /** Looks in all notes for the chosen words. */
    searchFor(view: EditorView): void {
        const { from, to } = view.state.selection.main;
        SearchSeeds.search(SearchSeeds.phrase(view.state.sliceDoc(from, to)));
    }

    /** The note is made and holds the text before the text leaves this note. */
    async moveOut(view: EditorView): Promise<void> {
        if (!ParsedState.tree(view.state)) return;
        const { from, to } = view.state.selection.main;
        const whole = CopyRange.of(view.state, from, to);
        const old = view.state.sliceDoc(whole.from, whole.to);
        // A sync can change this note while the question is open or the new note is saved.
        const same = () => view.state.sliceDoc(whole.from, whole.to) === old;
        const name = await this.overlays()?.prompt.ask({
            title: "Move to a new note",
            value: "",
            action: "New note",
        });
        if (!name) return;
        if (!same()) {
            this.overlays()?.toast.show("The note changed, so nothing was moved.");
            return;
        }
        const asked = { api: this.api, repoId: this.repoId, notePath: this.notePath, name };
        const made = await NewNote.make(asked, (message) => this.overlays()?.toast.show(message));
        if (!made) return;
        const saved = await this.api.saveDocument(this.repoId, {
            path: made.path,
            base_version: made.version,
            edits: [{ from: 0, to: 0, insert: whole.text }],
        });
        if (saved.kind !== "Saved") return;
        if (!same()) {
            this.overlays()?.toast.show("The note changed, so the text is now in both notes.");
            return;
        }
        view.dispatch({
            changes: { from: whole.from, to: whole.to, insert: `[[${made.name}]]` },
            userEvent: "format",
        });
    }
}
