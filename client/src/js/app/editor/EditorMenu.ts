import type { EditorView } from "@codemirror/view";
import { MENU_DIVIDER, type MenuEntry } from "../overlay/Menu";
import { SearchSeeds } from "../../../components/search/SearchSeeds";
import type { Overlays } from "../overlay/Overlays";
import type { Api } from "../services/Api";
import { CopyRange } from "./CopyRange";
import { LinkAt } from "./LinkAt";
import { LinkFormat } from "./LinkFormat";
import type { LinkOpener } from "./LinkOpener";
import { PasteHandler } from "./PasteHandler";

/** The right-click menus of a note: one for a link and one for the text. */
export class EditorMenu {
    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly notePath: string,
        private readonly opener: LinkOpener,
        private readonly overlays: () => Overlays | undefined,
    ) {}

    open(view: EditorView, event: MouseEvent): boolean {
        const overlays = this.overlays();
        // A held finger selects text, so it keeps what the system does.
        if (!overlays || (event as PointerEvent).pointerType === "touch") return false;
        const at = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
        const selected = view.state.selection.main;
        const inSelection = !selected.empty && at >= selected.from && at <= selected.to;
        const link = inSelection ? null : LinkAt.find(view.state, at);
        if (!inSelection) view.dispatch({ selection: { anchor: at } });
        const entries = link ? this.linkEntries(view, link) : this.textEntries(view);
        return overlays.contextMenu.open(event, link?.label ?? "Text", entries) !== null;
    }

    /** The menu of a selected picture or page. `remove` is null where the note is read only. */
    openEmbed(view: EditorView, event: MouseEvent, remove: (() => void) | null): void {
        const entries = this.textEntries(view);
        if (remove) {
            entries.push(MENU_DIVIDER, { label: "Remove from note", icon: "trash", pick: remove });
        }
        this.overlays()?.contextMenu.open(event, "Embed", entries);
    }

    linkEntries(view: EditorView, link: LinkAt): MenuEntry[] {
        const change = (from: number, to: number, insert: string) =>
            view.dispatch({ changes: { from, to, insert }, userEvent: "format" });
        return [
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
                    // The picker opens on the empty link.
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
                pick: () => change(link.from, link.to, link.label),
            },
        ];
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
        const files = PasteHandler.of(view.state);
        const adding: MenuEntry[] = [
            {
                label: "Paste",
                icon: "paste",
                hint: "Ctrl V",
                disabled: view.state.readOnly,
                pick: () => void files?.fromClipboard(view),
            },
        ];
        if (!view.state.readOnly) {
            adding.push({
                label: "Attach file...",
                icon: "plus",
                glyph: "attach",
                pick: () => void files?.choose(view),
            });
        }
        if (empty) return adding;
        const oneLine = !text.includes("\n");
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
            {
                label: "Move to a new note",
                icon: "note",
                disabled: !text.trim(),
                pick: () => void this.moveOut(view),
            },
            {
                label: "Search for this",
                icon: "search",
                disabled: !oneLine || !text.trim(),
                pick: () => this.searchFor(view),
            },
        ];
    }

    /** Looks in all notes for the chosen words. */
    searchFor(view: EditorView): void {
        const { from, to } = view.state.selection.main;
        SearchSeeds.search(view.state.sliceDoc(from, to).trim());
    }

    /** The note is made and holds the text before the text leaves this note. */
    async moveOut(view: EditorView): Promise<void> {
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
        const slash = this.notePath.lastIndexOf("/");
        const folder = slash < 0 ? null : this.notePath.slice(0, slash);
        const made = await this.api.createNote(this.repoId, folder, name);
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
        const title = made.path.slice(made.path.lastIndexOf("/") + 1).replace(/\.md$/, "");
        view.dispatch({
            changes: { from: whole.from, to: whole.to, insert: `[[${title}]]` },
            userEvent: "format",
        });
    }
}
