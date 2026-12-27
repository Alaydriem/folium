import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get } from "svelte/store";
import { EntryLook } from "../../components/look/parts/EntryLook";
import { SearchSeeds } from "../../components/search/SearchSeeds";
import type { ShellServices } from "../../components/shell/ShellServices";
import { TabState } from "../../components/shell/TabState";
import { TargetKinds } from "../../components/shell/TargetKinds";
import type { RenamePreview, TreeEntry } from "../bindings";
import { CoverRequests } from "./editor/CoverRequests";
import { DroppedFiles } from "./files/DroppedFiles";
import { FilePicker } from "./files/FilePicker";
import type { IncomingFile } from "./files/IncomingFile";
import { MapRequests } from "./graph/MapRequests";
import { NoteGraphRequests } from "./graph/NoteGraphRequests";
import { AppStore } from "./services/AppStore";

/**
 * What a right-click item does. A rename, a move or a delete first saves every open note of the
 * repo, and does not start when a save fails.
 */
export class FileActions {
    private static readonly BROWSER_WARNED = "browser-warned";

    constructor(private readonly services: ShellServices) {}

    async open(repoId: string, entry: TreeEntry): Promise<void> {
        const kind = TargetKinds.of(entry.kind);
        if (kind) {
            await this.services.tabs.open({ kind, repoId, path: entry.path }, { newTab: true });
            return;
        }
        await this.attempt(`Could not open ${entry.name}.`, repoId, () =>
            this.services.api.openExternal(repoId, entry.path),
        );
    }

    async openInBrowser(repoId: string, path: string): Promise<void> {
        const store = await AppStore.load();
        if (!(await store.get<boolean>(FileActions.BROWSER_WARNED))) {
            const yes = await this.services.overlays.confirm.ask({
                title: "Open in browser",
                body: "In your browser, this page can use the internet.",
                action: "Open in browser",
            });
            if (!yes) return;
            await store.set(FileActions.BROWSER_WARNED, true);
            await store.save();
        }
        await this.attempt("Could not open the browser.", repoId, () =>
            this.services.api.openExternal(repoId, path),
        );
    }

    async copyLink(repoId: string, entry: TreeEntry): Promise<void> {
        const note = entry.kind === "Note";
        const entries = get(this.services.tree.trees)[repoId]?.entries ?? [];
        // A name that two files have needs the path.
        const twice = entries.filter((other) => other.name === entry.name).length > 1;
        const target = twice ? entry.path : entry.name;
        const link = `[[${note ? target.replace(/\.md$/i, "") : target}]]`;
        await this.attempt("Could not copy the link.", repoId, async () => {
            await navigator.clipboard.writeText(link);
            this.services.overlays.toast.show("Link copied");
        });
    }

    chooseLook(repoId: string, path: string): void {
        this.services.pickers.set({ repoId, path });
    }

    // The note opens with the picker of its covers.
    async chooseCover(repoId: string, path: string): Promise<void> {
        CoverRequests.shared.ask(repoId, path);
        await this.services.tabs.open({ kind: "note", repoId, path });
    }

    async setPin(repoId: string, path: string, pinned: boolean): Promise<void> {
        await this.attempt("Could not change the pin.", repoId, () =>
            this.services.looks.setPin(repoId, path, pinned),
        );
    }

    async showInGraph(repoId: string, path: string): Promise<void> {
        NoteGraphRequests.shared.show(repoId, path);
        await this.services.tabs.open({ kind: "note", repoId, path }, { newTab: true });
    }

    async showOnMap(repoId: string, folder: string): Promise<void> {
        // Not the graph of one note, which has no map.
        await this.services.tabs.open({ kind: "graph", repoId }, { newTab: true });
        MapRequests.shared.ask(repoId, folder);
    }

    async rename(repoId: string, entry: TreeEntry): Promise<void> {
        if (!(await this.saved(repoId))) return;
        const extension = entry.kind === "Folder" ? "" : (/\.[^./]+$/.exec(entry.name)?.[0] ?? "");
        const stem = entry.name.slice(0, entry.name.length - extension.length);
        const parent = entry.path.slice(0, entry.path.length - entry.name.length);
        const noun = FileActions.noun(entry);
        const typed = await this.services.overlays.prompt.ask({
            title: `Rename ${noun}`,
            value: stem,
            body: await this.renameCount(repoId, entry.path, `${parent}${stem} 2${extension}`),
            action: `Rename ${noun}`,
        });
        const name = typed?.trim();
        if (!name || name === stem) return;
        await this.renameAs(repoId, entry.path, extension, name);
    }

    // Renames a file without the window that asks for the name. `name` is without the ending.
    // True when the file has that name at the end.
    async renameTo(repoId: string, path: string, name: string): Promise<boolean> {
        const extension = /\.[^./]+$/.exec(path)?.[0] ?? "";
        return this.renameAs(repoId, path, extension, name.trim());
    }

    private async renameAs(
        repoId: string,
        from: string,
        extension: string,
        name: string,
    ): Promise<boolean> {
        const { toast } = this.services.overlays;
        const parent = from.slice(0, from.lastIndexOf("/") + 1);
        const stem = from.slice(parent.length, from.length - extension.length);
        const to = `${parent}${name}${extension}`;
        if (to === from) return true;
        const problem = this.nameProblem(repoId, from, to, name);
        if (problem) {
            toast.show(problem);
            return false;
        }
        if (!(await this.saved(repoId))) return false;
        let done = false;
        await this.attempt(`Could not rename ${stem}.`, repoId, async () => {
            const preview = await this.services.api.renamePreview(repoId, from, to);
            if (preview.unread.length > 0 && !(await this.pastUnread(preview, "Rename"))) return;
            await this.relocate(repoId, preview);
            done = true;
            const { links } = preview;
            const updated = links ? ` ${links} ${links === 1 ? "link" : "links"} updated.` : "";
            this.undoable(`Renamed to ${name}.${updated}`, () => this.back(repoId, preview));
        });
        return done;
    }

    // The files on the disk decide at the end. This finds what the person can put right at once.
    private nameProblem(repoId: string, from: string, to: string, name: string): string | null {
        if (/[\\/]/.test(name)) return "A name cannot hold a slash.";
        if (!name) return "A name cannot be empty.";
        if (name.startsWith(".")) return "A name cannot start with a dot.";
        const entries = get(this.services.tree.trees)[repoId]?.entries ?? [];
        const wanted = to.toLowerCase();
        const used = entries.find(({ path }) => path !== from && path.toLowerCase() === wanted);
        if (!used) return null;
        const noun = FileActions.noun(used);
        return `This folder already has ${noun === "artifact" ? "an" : "a"} ${noun} with that name.`;
    }

    // Whether `move` has something to do.
    static canMove(from: string, folder: string | null): boolean {
        const parent = from.slice(0, Math.max(0, from.lastIndexOf("/"))) || null;
        return folder !== parent && folder !== from && !folder?.startsWith(`${from}/`);
    }

    // Moves into `folder`, or to the top of the repo for `null`.
    async move(repoId: string, from: string, folder: string | null): Promise<void> {
        const name = from.slice(from.lastIndexOf("/") + 1);
        const to = folder ? `${folder}/${name}` : name;
        if (!FileActions.canMove(from, folder)) return;
        if (!(await this.saved(repoId))) return;
        const label = EntryLook.label(name);
        await this.attempt(`Could not move ${label}.`, repoId, async () => {
            const preview = await this.services.api.renamePreview(repoId, from, to);
            if (preview.unread.length > 0) {
                if (!(await this.pastUnread(preview, "Move"))) return;
            } else if (preview.notes > 0) {
                const yes = await this.services.overlays.confirm.ask({
                    title: `Move ${label}?`,
                    body: `${FileActions.linking(preview.notes, preview.links)} Folium updates those links for you.`,
                    action: "Move",
                });
                if (!yes) return;
            }
            await this.relocate(repoId, preview);
            this.undoable(`Moved ${label}`, () => this.back(repoId, preview));
        });
    }

    async duplicate(repoId: string, entry: TreeEntry): Promise<void> {
        if (!(await this.saved(repoId))) return;
        await this.attempt(`Could not duplicate ${entry.name}.`, repoId, async () => {
            const copy = await this.services.api.duplicateEntry(repoId, entry.path);
            await this.services.tree.load(repoId);
            const name = EntryLook.label(copy.slice(copy.lastIndexOf("/") + 1));
            this.services.overlays.toast.show(`Made ${name}`);
        });
    }

    async reveal(repoId: string, path: string | null): Promise<void> {
        await this.attempt("Could not show the folder.", repoId, () =>
            this.services.api.revealEntry(repoId, path),
        );
    }

    async delete(repoId: string, entry: TreeEntry): Promise<void> {
        if (!(await this.saved(repoId))) return;
        const noun = FileActions.noun(entry);
        const label = entry.kind === "Folder" ? entry.name : EntryLook.label(entry.name);
        await this.attempt(`Could not delete ${label}.`, repoId, async () => {
            const notes = await this.linkingNotes(repoId, entry);
            const stays =
                notes === 1
                    ? "Its text stays, but that link will open nothing."
                    : "Their text stays, but those links will open nothing.";
            const links = notes === 0 ? "" : `${FileActions.linking(notes)} ${stays} `;
            const yes = await this.services.overlays.confirm.ask({
                title: `Delete ${label}?`,
                body: `${links}You can bring the ${noun} back for 30 days.`,
                action: `Delete ${noun}`,
                cancel: "Keep it",
                danger: true,
            });
            // The question can stay open while a screen takes new text.
            if (!yes || !(await this.saved(repoId))) return;
            const item = await this.services.api.deleteEntry(repoId, entry.path);
            await this.services.tree.load(repoId);
            this.undoable(`Deleted ${label}`, () =>
                this.attempt(`Could not bring ${label} back.`, repoId, async () => {
                    await this.services.api.restoreTrash(repoId, item.id);
                    await this.services.tree.load(repoId);
                }),
            );
        });
    }

    async newNote(repoId: string, folder: string): Promise<void> {
        const name = await this.askName("New note");
        if (!name) return;
        await this.attempt("Could not make the note.", repoId, async () => {
            const made = await this.services.api.createNote(repoId, folder, name);
            await this.services.tree.load(repoId);
            this.services.tree.toggle(repoId, folder, true);
            await this.services.tabs.open(
                { kind: "note", repoId, path: made.path },
                { newTab: true },
            );
        });
    }

    async newFolder(repoId: string, folder: string): Promise<void> {
        const name = await this.askName("New folder");
        if (!name) return;
        await this.attempt("Could not make the folder.", repoId, async () => {
            await this.services.api.createFolder(repoId, folder, name);
            await this.services.tree.load(repoId);
            this.services.tree.toggle(repoId, folder, true);
        });
    }

    // Asks for files and adds them to `folder`, or to the top of the repo for `null`.
    async addFiles(repoId: string, folder: string | null): Promise<void> {
        const files = await FilePicker.pick();
        if (files.length > 0) await this.addIncoming(repoId, folder, DroppedFiles.of(files));
    }

    async addIncoming(repoId: string, folder: string | null, files: IncomingFile[]): Promise<void> {
        const [first] = await this.services.importer.toFolder(repoId, folder, files);
        if (!first) return;
        await this.services.tree.load(repoId);
        const above = folder ? `${folder}/` : "";
        // For a dropped folder this is the folder itself.
        const path = above + first.slice(above.length).split("/")[0];
        this.services.tree.expandTo(repoId, path);
        this.services.tree.brought.set({ repoId, path });
    }

    searchIn(folder: string): void {
        SearchSeeds.bind(() => this.services.search());
        SearchSeeds.search("", folder);
    }

    async leaveOut(repoId: string, folder: string): Promise<void> {
        const change = (left_out: string[], shown: string[]) =>
            this.attempt("Could not change the graph.", repoId, () =>
                this.services.api.setGraphLayout(repoId, {
                    placed: [],
                    released: [],
                    left_out,
                    shown,
                }),
            );
        await change([folder], []);
        this.undoable("Left out of the graph", () => change([], [folder]));
    }

    async syncNow(repoId: string): Promise<void> {
        await this.attempt("Could not sync.", repoId, () => this.services.repos.syncNow(repoId));
    }

    async history(repoId: string): Promise<void> {
        await this.services.tabs.open({ kind: "history", repoId }, { newTab: true });
    }

    async settings(): Promise<void> {
        await this.services.tabs.open({ kind: "repos", repoId: "" }, { newTab: true });
    }

    async removeRepo(repoId: string, name: string): Promise<void> {
        const yes = await this.services.overlays.confirm.ask({
            title: `Remove ${name} from Folium?`,
            body: "Folium takes it off this list. Its files stay where they are.",
            action: "Remove",
            cancel: "Keep it",
            danger: true,
        });
        if (yes && !(await this.services.repos.forget(repoId))) {
            this.services.overlays.toast.show("Could not save. The repo stays in the list.");
        }
    }

    async closeTab(tabId: string): Promise<void> {
        await this.services.tabs.close(tabId);
    }

    async pinTab(tabId: string, pinned: boolean): Promise<void> {
        await this.services.tabs.pin(tabId, pinned);
    }

    async closeOthers(tabId: string): Promise<void> {
        const others = get(this.services.tabs.state).tabs.filter((tab) => tab.id !== tabId);
        await this.services.tabs.select(tabId);
        for (const tab of others) await this.services.tabs.close(tab.id);
    }

    async showInSidebar(tabId: string): Promise<void> {
        const tab = get(this.services.tabs.state).tabs.find((one) => one.id === tabId);
        const target = TabState.target(tab);
        if (!target?.path) return;
        await this.services.tabs.select(tabId);
        await this.services.repos.select(target.repoId);
        this.services.tree.expandTo(target.repoId, target.path);
    }

    private static noun(entry: TreeEntry): string {
        if (entry.kind === "Folder") return "folder";
        if (entry.kind === "Note") return "note";
        return entry.kind === "Artifact" ? "artifact" : "file";
    }

    private static linking(notes: number, links: number = notes): string {
        const first = notes === 1 ? "1 note links to it" : `${notes} notes link to it`;
        return links > notes ? `${first}, with ${links} links.` : `${first}.`;
    }

    private async saved(repoId: string): Promise<boolean> {
        try {
            await this.services.flushes.flushRepo(repoId);
            return true;
        } catch {
            this.services.overlays.toast.show("Could not save. Nothing was changed.");
            return false;
        }
    }

    // The error can name a path, so only the repo is logged.
    private async attempt(
        message: string,
        repoId: string,
        action: () => Promise<unknown>,
    ): Promise<void> {
        try {
            await action();
        } catch {
            this.services.overlays.toast.show(message);
            await warn("a file action failed", { repo_id: repoId });
        }
    }

    private undoable(message: string, undo: () => Promise<void>): void {
        this.services.overlays.toast.show(message, { label: "Undo", run: () => void undo() });
    }

    private async askName(title: string): Promise<string | null> {
        const typed = await this.services.overlays.prompt.ask({ title, value: "", action: title });
        return typed?.trim() || null;
    }

    // The count before the new name is known. A name that is free stands in for it.
    private async renameCount(repoId: string, from: string, probe: string): Promise<string> {
        try {
            const { notes, links } = await this.services.api.renamePreview(repoId, from, probe);
            if (notes === 0) return "No notes link to it.";
            return `${FileActions.linking(notes, links)} Folium updates those links for you.`;
        } catch {
            return "";
        }
    }

    private pastUnread(preview: RenamePreview, action: string): Promise<boolean> {
        const names = preview.unread.map((note) => note.path).join(", ");
        return this.services.overlays.confirm.ask({
            title: `${action} anyway?`,
            body:
                `${FileActions.linking(preview.notes, preview.links)} Folium cannot read ` +
                `these notes, so their links stay as they are: ${names}`,
            action,
        });
    }

    private relocate(repoId: string, { from, to, unread }: RenamePreview): Promise<void> {
        const left = unread.map((note) => note.path);
        return this.services.tree.relocate(repoId, from, to, left);
    }

    private async back(repoId: string, done: RenamePreview): Promise<void> {
        if (!(await this.saved(repoId))) return;
        await this.attempt("Could not undo.", repoId, async () => {
            const preview = await this.services.api.renamePreview(repoId, done.to, done.from);
            if (preview.unread.length > 0 && !(await this.pastUnread(preview, "Undo"))) return;
            await this.relocate(repoId, preview);
        });
    }

    // The notes outside the entry that link to it or to a file inside it.
    private async linkingNotes(repoId: string, entry: TreeEntry): Promise<number> {
        const inside = (path: string) => path === entry.path || path.startsWith(`${entry.path}/`);
        const files =
            entry.kind === "Folder"
                ? (await this.services.api.listTree(repoId)).filter(
                      (one) => one.kind !== "Folder" && inside(one.path),
                  )
                : [entry];
        const answers = await Promise.all(
            files.map((file) => this.services.api.noteLinks(repoId, file.path)),
        );
        const from = answers.flatMap((links) => links.incoming.map((link) => link.from_path));
        return new Set(from.filter((path) => !inside(path))).size;
    }
}
