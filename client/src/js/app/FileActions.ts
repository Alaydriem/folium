import type { MenuItem } from "./overlay/Menu";
import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { get } from "svelte/store";
import type { HeldSelection } from "../../components/library/HeldSelection";
import { Selection } from "../../components/library/Selection";
import { EntryLook } from "../../components/look/parts/EntryLook";
import { SearchSeeds } from "../../components/search/SearchSeeds";
import type { ShellServices } from "../../components/shell/ShellServices";
import { TabState } from "../../components/shell/TabState";
import type { TabTarget } from "../../components/shell/TabTarget";
import { TargetKinds } from "../../components/shell/TargetKinds";
import type { RenamePreview, TreeEntry } from "../bindings";
import { CoverRequests } from "./editor/CoverRequests";
import { WriteRequests } from "./editor/WriteRequests";
import { DroppedFiles } from "./files/DroppedFiles";
import { FilePicker } from "./files/FilePicker";
import { FolderCut } from "./files/FolderCut";
import type { IncomingFile } from "./files/IncomingFile";
import { MovedText } from "./files/MovedText";
import { MapRequests } from "./graph/MapRequests";
import { NoteGraphRequests } from "./graph/NoteGraphRequests";
import { OutsideLink } from "./links/OutsideLink";

/**
 * What a right-click item does. A rename, a move or a delete first saves every open note of the
 * repo, and does not start when a save fails.
 */
export class FileActions {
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

    async openBeside(repoId: string, entry: TreeEntry): Promise<void> {
        const target = this.beside(repoId, entry);
        if (target) await this.services.tabs.beside(target);
    }

    // For a file that is dragged to an edge of the page.
    async dragBeside(
        repoId: string,
        entry: Pick<TreeEntry, "kind" | "path">,
        side: "left" | "right",
    ): Promise<void> {
        const target = this.beside(repoId, entry);
        if (target) await this.services.tabs.dragFileBeside(target, side);
    }

    // Null for a file that cannot stand on a side.
    private beside(repoId: string, entry: Pick<TreeEntry, "kind" | "path">): TabTarget | null {
        const kind = TargetKinds.of(entry.kind);
        return kind ? { kind, repoId, path: entry.path } : null;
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

    async copyOutsideLink(repoId: string, entry: TreeEntry): Promise<void> {
        const repo = get(this.services.repos.repos).find((one) => one.id === repoId);
        if (!repo) return;
        const link = OutsideLink.of(repo.name, entry.path, entry.kind);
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
        await this.attempt("Could not change the pin.", repoId, async () => {
            await this.services.looks.setPin(repoId, path, pinned);
            // The list of pins holds the shown notebooks only, so nothing else would tell.
            if (pinned && !this.services.shown.isShown(repoId)) {
                const why = "Pinned. It shows when the notebook is shown.";
                this.services.overlays.toast.show(why);
            }
        });
    }

    // The list says that the folder is hidden and has a way back, also after the Undo is gone.
    async setHidden(repoId: string, folder: string, hidden: boolean): Promise<void> {
        const change = (to: boolean) =>
            this.attempt("Could not change the folder.", repoId, async () => {
                if (to) this.services.tree.hidden.conceal(repoId, [folder]);
                await this.services.looks.setHidden(repoId, folder, to);
                if (hidden && to) {
                    this.undoable("Hidden from the list", () => change(false));
                }
            });
        await change(hidden);
    }

    async markSet(repoId: string, folder: string, marked: boolean): Promise<void> {
        await this.attempt("Could not change the folder.", repoId, () =>
            this.services.looks.markSet(repoId, folder, marked),
        );
    }

    // Null gives the set its first file as cover again.
    async chooseSetCover(repoId: string, folder: string, cover: string | null): Promise<void> {
        await this.attempt("Could not change the cover.", repoId, () =>
            this.services.looks.chooseSetCover(repoId, folder, cover),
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

    // As `renameTo`, for a name that holds its ending.
    async renameFile(repoId: string, path: string, name: string): Promise<boolean> {
        return this.renameAs(repoId, path, "", name.trim());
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
            if (this.lockedBy([preview], "changed")) return;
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

    // Moves into `folder`, or to the top of the repo for `null`. True when it moved.
    async move(repoId: string, from: string, folder: string | null): Promise<boolean> {
        return this.moveOne(repoId, from, folder, []);
    }

    // Moves several into `folder` with one Undo. A file that does not move does not stop the
    // others. True when at least one moved.
    async moveAll(
        repoId: string,
        entries: TreeEntry[],
        folder: string | null,
        held?: HeldSelection,
    ): Promise<boolean> {
        return this.moveMany(repoId, entries, folder, [], held);
    }

    // Moves into the folder of a typed name or path, from the top of the repo. A folder that is
    // there is used, also when only the capitals differ, and the others are made when
    // something moves. True when at least one moved.
    async moveToNew(
        repoId: string,
        entries: TreeEntry[],
        typed: string,
        held?: HeldSelection,
    ): Promise<boolean> {
        const names = typed
            .split("/")
            .map((name) => name.trim())
            .filter((name) => name);
        const problem = FileActions.folderProblem(names);
        if (problem) {
            this.services.overlays.toast.show(`${problem} Nothing was moved.`);
            return false;
        }
        if (!(await this.saved(repoId))) return false;
        let moved = false;
        const picked = Selection.outermost(entries);
        await this.attempt("Could not make the folder.", repoId, async () => {
            const tree = await this.services.api.listTree(repoId);
            let folder = "";
            const missing: string[] = [];
            for (const name of names) {
                const path = folder ? `${folder}/${name}` : name;
                const there = missing.length
                    ? undefined
                    : tree.find(
                          (one) =>
                              one.kind === "Folder" &&
                              one.path.toLowerCase() === path.toLowerCase(),
                      );
                if (there) folder = there.path;
                else {
                    folder = path;
                    missing.push(name);
                }
            }
            moved =
                picked.length === 1 && !held
                    ? await this.moveOne(repoId, picked[0].path, folder, missing)
                    : await this.moveMany(repoId, picked, folder, missing, held);
        });
        return moved;
    }

    // `missing` holds the last names of `folder` that are still to be made.
    private async moveOne(
        repoId: string,
        from: string,
        folder: string | null,
        missing: string[],
    ): Promise<boolean> {
        const name = from.slice(from.lastIndexOf("/") + 1);
        const to = folder ? `${folder}/${name}` : name;
        if (!FileActions.canMove(from, folder) || !(await this.saved(repoId))) return false;
        const label = EntryLook.label(name);
        let moved = false;
        await this.attempt(`Could not move ${label}.`, repoId, async () => {
            const refused = async () => {
                const tree = await this.services.api.listTree(repoId);
                if (!FileActions.holds(tree, folder, missing)) return MovedText.GONE;
                const wanted = to.toLowerCase();
                const used = tree.find((one) => one.path.toLowerCase() === wanted);
                return used ? MovedText.inUse(folder, used.kind) : null;
            };
            let why = await refused();
            if (why) {
                this.services.overlays.toast.show(why);
                return;
            }
            const preview = await this.services.api.renamePreview(repoId, from, to);
            if (this.lockedBy([preview])) return;
            if (preview.unread.length > 0) {
                if (!(await this.pastUnread(preview, "Move"))) return;
                // The question can stay open while a screen takes new text and files change.
                if (!(await this.saved(repoId))) return;
                why = await refused();
                if (why) {
                    this.services.overlays.toast.show(why);
                    return;
                }
            }
            const there = await this.thereByNow(repoId, folder, missing);
            if (!there) return;
            // Another made a part of the folder: all is asked again for the one that is there.
            if (there.missing.length < missing.length) {
                moved = await this.moveOne(repoId, from, there.folder, there.missing);
                return;
            }
            if (!(await this.makeFolders(repoId, folder, missing))) return;
            await this.relocate(repoId, preview);
            moved = true;
            await this.services.folderUses.used(repoId, folder ?? "");
            const message = MovedText.moved(folder, preview.others.length);
            this.undoable(message, () => this.back(repoId, preview));
        });
        return moved;
    }

    private async moveMany(
        repoId: string,
        entries: TreeEntry[],
        folder: string | null,
        missing: string[],
        held?: HeldSelection,
    ): Promise<boolean> {
        const picked = Selection.outermost(entries);
        const going = picked.filter((entry) => FileActions.canMove(entry.path, folder));
        if (going.length === 0 || !(await this.saved(repoId))) return false;
        let moved = false;
        const many = MovedText.count(going.length, held?.word);
        await this.attempt(`Could not move ${many}.`, repoId, async () => {
            const tree = await this.services.api.listTree(repoId);
            if (!FileActions.holds(tree, folder, missing)) {
                this.services.overlays.toast.show(MovedText.GONE);
                return;
            }
            // Names that are in use, so that no file takes the place of another one.
            const taken = new Set(tree.map((entry) => entry.path.toLowerCase()));
            const previews: RenamePreview[] = [];
            const moving: TreeEntry[] = [];
            let inUse = 0;
            // What holds the name of the last file that stays.
            let there: TreeEntry["kind"] | undefined;
            for (const entry of going) {
                const to = folder ? `${folder}/${entry.name}` : entry.name;
                if (taken.has(to.toLowerCase())) {
                    inUse += 1;
                    const wanted = to.toLowerCase();
                    there = tree.find((one) => one.path.toLowerCase() === wanted)?.kind;
                    continue;
                }
                try {
                    previews.push(await this.services.api.renamePreview(repoId, entry.path, to));
                    moving.push(entry);
                    taken.add(to.toLowerCase());
                } catch {
                    await warn("a file of several was not moved", { repo_id: repoId });
                }
            }
            const done: { preview: RenamePreview; kind: TreeEntry["kind"] }[] = [];
            if (this.lockedBy(previews)) return;
            if (previews.length > 0) {
                const unread = FileActions.unreadOf(previews);
                if (unread.length > 0) {
                    const notes = await this.linkingNotes(repoId, moving, tree);
                    if (held && !held.shown()) return;
                    const all = {
                        from: "",
                        to: "",
                        notes,
                        links: notes,
                        others: [],
                        locked: [],
                        unread,
                    };
                    if (!(await this.pastUnread(all, "Move", FileActions.them(moving)))) return;
                }
                if (held && !held.shown()) return;
                // The question can stay open while a screen takes new text.
                if (!(await this.saved(repoId))) return;
                if (!(await this.unchanged(repoId, picked, tree, held))) {
                    this.services.overlays.toast.show("The files changed, so nothing was moved.");
                    return;
                }
                const now = await this.services.api.listTree(repoId);
                if (!FileActions.holds(now, folder, missing)) {
                    this.services.overlays.toast.show(MovedText.GONE);
                    return;
                }
                const there = await this.thereByNow(repoId, folder, missing);
                if (!there) return;
                if (there.missing.length < missing.length) {
                    const { folder: found, missing: rest } = there;
                    moved = await this.moveMany(repoId, entries, found, rest, held);
                    return;
                }
                if (!(await this.makeFolders(repoId, folder, missing))) return;
                for (const [at, preview] of previews.entries()) {
                    try {
                        await this.relocate(repoId, preview);
                        done.push({ preview, kind: moving[at].kind });
                    } catch {
                        await warn("a file of several was not moved", { repo_id: repoId });
                    }
                }
            }
            const failed = going.length - inUse - done.length;
            if (done.length === 0) {
                const why = failed === 0 ? ": the name is in use." : ".";
                // One file is said as a move of one.
                const said =
                    going.length === 1 && there
                        ? MovedText.inUse(folder, there)
                        : `Could not move ${many}${why}`;
                this.services.overlays.toast.show(said);
                return;
            }
            // A note can link to several of them, and one that moved too is not counted.
            const gone = done.map((one) => one.preview.from);
            const notes = new Set(
                done
                    .flatMap((one) => one.preview.others)
                    .filter((path) => !FileActions.within(path, gone)),
            ).size;
            // One file is said as a move of one.
            const several = going.length === 1 ? undefined : done.length;
            const said = [MovedText.moved(folder, notes, several, held?.word)];
            if (failed > 0) said.push(`${failed} could not be moved.`);
            if (inUse > 0) said.push(`${inUse} stayed because the name is in use.`);
            const message = said.join(" ");
            moved = true;
            await this.services.folderUses.used(repoId, folder ?? "");
            this.undoable(message, () => this.backAll(repoId, done, held?.word));
        });
        return moved;
    }

    // Deletes several with one question and one Undo.
    async deleteAll(repoId: string, entries: TreeEntry[], held?: HeldSelection): Promise<void> {
        await this.deleteAcross([{ repoId, entries, held }]);
    }

    // As `deleteAll`, for files of several notebooks. Each file goes in its own notebook, and
    // nothing is deleted when the files of one of them changed during the question. True when
    // at least one was deleted.
    async deleteAcross(
        picked: { repoId: string; entries: TreeEntry[]; held?: HeldSelection }[],
    ): Promise<boolean> {
        const parts = picked
            .map((part) => ({ ...part, going: Selection.outermost(part.entries) }))
            .filter((part) => part.going.length > 0);
        if (parts.length === 0) return false;
        for (const { repoId } of parts) {
            if (!(await this.saved(repoId))) return false;
        }
        let deleted = false;
        const going = parts.flatMap((part) => part.going);
        const word = parts[0].held?.word;
        const many = MovedText.count(going.length, word);
        await this.attempt(`Could not delete ${many}.`, parts[0].repoId, async () => {
            const read: ((typeof parts)[number] & { tree: TreeEntry[] })[] = [];
            let notes = 0;
            const inside: TreeEntry[] = [];
            for (const part of parts) {
                const tree = await this.services.api.listTree(part.repoId);
                notes += await this.linkingNotes(part.repoId, part.going, tree);
                inside.push(...FileActions.filesOf(part.going, tree));
                read.push({ ...part, tree });
            }
            const one = going.length === 1;
            const stays =
                notes > 1
                    ? "Their text stays, but those links will open nothing."
                    : one
                      ? "Its text stays, but that link will open nothing."
                      : "Its text stays, but those links will open nothing.";
            const links =
                notes === 0
                    ? ""
                    : `${FileActions.linking(notes, notes, FileActions.them(going))} ${stays} `;
            const files = going.some((entry) => entry.kind === "Folder")
                ? ` (${FileActions.holding(inside)})`
                : "";
            if (read.some((part) => part.held && !part.held.shown())) return;
            const yes = await this.services.overlays.confirm.ask({
                title:
                    read.length > 1
                        ? this.deleteFrom(
                              read.map((part) => part.repoId),
                              inside,
                          )
                        : `Delete ${many}${files}?`,
                body: `${links}You can bring the ${word ?? "artifact"}${one ? "" : "s"} back for 30 days.`,
                action: `Delete ${many}`,
                cancel: one ? "Keep it" : "Keep them",
                danger: true,
            });
            if (!yes) return;
            // The question can stay open while a screen takes new text.
            for (const { repoId } of read) {
                if (!(await this.saved(repoId))) return;
            }
            for (const part of read) {
                if (!(await this.unchanged(part.repoId, part.going, part.tree, part.held))) {
                    this.services.overlays.toast.show("The files changed, so nothing was deleted.");
                    return;
                }
            }
            const items: { repoId: string; id: string; path: string }[] = [];
            for (const { repoId, going } of read) {
                for (const { path } of going) {
                    try {
                        const { id } = await this.services.api.deleteEntry(repoId, path);
                        items.push({ repoId, id, path });
                    } catch {
                        await warn("a file of several was not deleted", { repo_id: repoId });
                    }
                }
                await this.services.tree.load(repoId);
            }
            if (items.length === 0) {
                this.services.overlays.toast.show(`Could not delete ${many}.`);
                return;
            }
            const failed = going.length - items.length;
            const rest = failed ? `. ${failed} could not be deleted.` : "";
            this.undoable(`Deleted ${MovedText.count(items.length, word)}${rest}`, () =>
                this.restoreAll(items, word),
            );
            deleted = true;
        });
        return deleted;
    }

    // Shows Files with the folders above the path open and its row marked.
    async openFolder(repoId: string, path: string): Promise<void> {
        await this.attempt("Could not open the folder.", repoId, async () => {
            await this.inSidebar(repoId);
            if (!get(this.services.tree.trees)[repoId]) await this.services.tree.load(repoId);
            // The marked file needs a row, also when its folder leaves it out.
            this.showOthers(repoId, [path]);
            this.services.tree.expandTo(repoId, path);
            this.services.tree.mark(repoId, path);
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

    async delete(repoId: string, entry: TreeEntry): Promise<void> {
        if (!(await this.saved(repoId))) return;
        const noun = FileActions.noun(entry);
        const label = entry.kind === "Folder" ? entry.name : EntryLook.label(entry.name);
        await this.attempt(`Could not delete ${label}.`, repoId, async () => {
            const tree = entry.kind === "Folder" ? await this.services.api.listTree(repoId) : [];
            const notes = await this.linkingNotes(repoId, [entry], tree);
            const stays =
                notes === 1
                    ? "Its text stays, but that link will open nothing."
                    : "Their text stays, but those links will open nothing.";
            const links = notes === 0 ? "" : `${FileActions.linking(notes)} ${stays} `;
            const unseen = entry.kind === "Folder" ? this.unseen(repoId, entry, tree) : "";
            const yes = await this.services.overlays.confirm.ask({
                title: `Delete ${label}${unseen}?`,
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
        const name = await this.askName("New note", repoId);
        if (name) await this.makeNote(repoId, folder, name);
    }

    // The first note of a new notebook. No name is asked for, so that the person writes at once.
    async newUntitled(repoId: string): Promise<void> {
        await this.makeNote(repoId, "", "Untitled", true);
    }

    private async makeNote(
        repoId: string,
        folder: string,
        name: string,
        write = false,
    ): Promise<void> {
        await this.attempt("Could not make the note.", repoId, async () => {
            // An empty folder is the top of the repo.
            const made = await this.services.api.createNote(repoId, folder || null, name);
            await this.services.tree.load(repoId);
            // What is made is seen in the list.
            void this.services.opened.toggle(repoId, true);
            if (folder) this.services.tree.toggle(repoId, folder, true);
            if (write) WriteRequests.shared.ask(repoId, made.path);
            await this.services.tabs.open(
                { kind: "note", repoId, path: made.path },
                { newTab: true },
            );
        });
    }

    async newFolder(repoId: string, folder: string): Promise<void> {
        const name = await this.askName("New folder", repoId);
        if (!name) return;
        await this.attempt("Could not make the folder.", repoId, async () => {
            // An empty folder is the top of the repo.
            const made = await this.services.api.createFolder(repoId, folder || null, name);
            this.services.tree.forget(repoId, made);
            await this.services.tree.load(repoId);
            if (folder) this.services.tree.toggle(repoId, folder, true);
        });
    }

    // Asks for files and adds them to `folder`, or to the top of the repo for `null`.
    async addFiles(repoId: string, folder: string | null): Promise<void> {
        const files = await FilePicker.pick();
        if (files.length > 0) await this.addIncoming(repoId, folder, DroppedFiles.of(files));
    }

    async addIncoming(repoId: string, folder: string | null, files: IncomingFile[]): Promise<void> {
        const added = await this.services.importer.toFolder(repoId, folder, files);
        const [first] = added;
        if (!first) return;
        await this.services.tree.load(repoId);
        this.showOthers(repoId, added);
        const above = folder ? `${folder}/` : "";
        // For a dropped folder this is the folder itself.
        const path = above + first.slice(above.length).split("/")[0];
        this.services.tree.expandTo(repoId, path);
        this.services.tree.brought.set({ repoId, path });
    }

    // The files of a folder that go with it although the list leaves them out, as its question
    // names them.
    private unseen(repoId: string, folder: TreeEntry, tree: TreeEntry[]): string {
        const { others } = this.services.tree;
        const count = FileActions.filesOf([folder], tree).filter(
            (file) => file.kind === "Other" && !others.shown(repoId, FolderCut.parent(file.path)),
        ).length;
        if (count === 0) return "";
        return ` (${count} ${count === 1 ? "file" : "files"} not shown)`;
    }

    // A file that the person added or asked for is not left out, also when Folium cannot open it.
    private showOthers(repoId: string, added: string[]): void {
        const entries = get(this.services.tree.trees)[repoId]?.entries ?? [];
        const wanted = new Set(added);
        const { others } = this.services.tree;
        for (const { path, kind } of entries) {
            if (kind !== "Other" || !wanted.has(path)) continue;
            const folder = FolderCut.parent(path);
            if (!others.shown(repoId, folder)) others.toggle(repoId, folder);
        }
    }

    // Search opens with only the notebook of the folder chosen.
    searchIn(repoId: string, folder: string): void {
        SearchSeeds.bind(() => this.services.search());
        SearchSeeds.search("", folder, repoId);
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

    // In the tab of the note, so that back leads to the note.
    async versions(repoId: string, path: string): Promise<void> {
        const { tabs } = this.services;
        const note: TabTarget = { kind: "note", repoId, path };
        if (!TabState.same(TabState.target(tabs.activeTab()), note)) await tabs.open(note);
        await tabs.open({ kind: "versions", repoId, path });
    }

    async settings(repoId: string): Promise<void> {
        await this.services.openSettings(repoId);
    }

    // The line that says why "Sync now" is off, and leads to the switch.
    syncOff(): MenuItem[] {
        if (!get(this.services.repos.paused)) return [];
        return [
            {
                label: "Sync of all notebooks is off",
                icon: "settings",
                pick: () => void this.services.openSettings(null, "sync"),
            },
        ];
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
            this.services.overlays.toast.show("Could not save. The notebook stays in the list.");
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
        await this.inSidebar(target.repoId);
        this.services.tree.expandTo(target.repoId, target.path);
    }

    // A notebook that is asked for in the sidebar is open there. The eye stays as it is.
    private async inSidebar(repoId: string): Promise<void> {
        await this.services.opened.toggle(repoId, true);
        await this.services.repos.select(repoId);
    }

    // Whether the part of `folder` that is not to be made is in the tree.
    private static holds(tree: TreeEntry[], folder: string | null, missing: string[]): boolean {
        const parts = folder?.split("/") ?? [];
        const base = parts.slice(0, parts.length - missing.length).join("/");
        return !base || tree.some((one) => one.kind === "Folder" && one.path === base);
    }

    // What of `folder` is still to be made, with the folders that are there by now as they are
    // written. Null, and said so, when a file has one of the names.
    private async thereByNow(
        repoId: string,
        folder: string | null,
        missing: string[],
    ): Promise<{ folder: string | null; missing: string[] } | null> {
        if (missing.length === 0) return { folder, missing };
        const tree = await this.services.api.listTree(repoId);
        const parts = folder?.split("/") ?? [];
        let at = parts.slice(0, parts.length - missing.length).join("/");
        const rest = [...missing];
        while (rest.length > 0) {
            const path = (at ? `${at}/${rest[0]}` : rest[0]).toLowerCase();
            const found = tree.find((one) => one.path.toLowerCase() === path);
            if (!found) break;
            if (found.kind !== "Folder") {
                this.services.overlays.toast.show(MovedText.NOT_MADE);
                return null;
            }
            at = found.path;
            rest.shift();
        }
        return { folder: [at, ...rest].filter(Boolean).join("/"), missing: rest };
    }

    // False, and said so, when a folder got another name than the wanted one. Nothing is
    // deleted then.
    private async makeFolders(
        repoId: string,
        folder: string | null,
        missing: string[],
    ): Promise<boolean> {
        const parts = folder?.split("/") ?? [];
        for (let at = parts.length - missing.length; at < parts.length; at += 1) {
            const above = parts.slice(0, at).join("/");
            const made = await this.services.api.createFolder(repoId, above || null, parts[at]);
            if (made !== parts.slice(0, at + 1).join("/")) {
                this.services.overlays.toast.show(MovedText.NOT_MADE);
                return false;
            }
        }
        return true;
    }

    // Why no folder can have one of these names, so that none is made before a later one fails.
    private static folderProblem(names: string[]): string | null {
        if (names.length === 0) return "A name cannot be empty.";
        for (const name of names) {
            if (name.startsWith(".")) return "A folder name cannot start with a dot.";
            if (/[\\:*?"<>|\p{Cc}]/u.test(name)) {
                return 'A folder name cannot hold \\ : * ? " < > or |.';
            }
            if (name.endsWith(".")) return "A folder name cannot end with a dot.";
            // Windows keeps these for itself, and git the last one.
            const stem = name.split(".")[0].trimEnd();
            if (
                /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[1-9¹²³])$/i.test(stem) ||
                /^git~1$/i.test(name)
            ) {
                return `A folder cannot have the name ${name}.`;
            }
        }
        return null;
    }

    private static noun(entry: TreeEntry): string {
        if (entry.kind === "Folder") return "folder";
        if (entry.kind === "Note") return "note";
        return entry.kind === "Artifact" ? "artifact" : "file";
    }

    private static linking(notes: number, links: number = notes, them = "it"): string {
        const first = notes === 1 ? `1 note links to ${them}` : `${notes} notes link to ${them}`;
        return links > notes ? `${first}, with ${links} links.` : `${first}.`;
    }

    private static them(entries: TreeEntry[]): string {
        return entries.length === 1 ? "it" : "them";
    }

    // The files that are the entries or inside them. `tree` is read for folders alone.
    private static filesOf(entries: TreeEntry[], tree: TreeEntry[]): TreeEntry[] {
        return entries.flatMap((entry) =>
            entry.kind === "Folder"
                ? tree.filter(
                      (one) => one.kind !== "Folder" && one.path.startsWith(`${entry.path}/`),
                  )
                : [entry],
        );
    }

    // What goes with a delete, with the files named that are no artifacts.
    private static holding(files: TreeEntry[]): string {
        const notes = files.filter((file) => file.kind === "Note").length;
        const others = files.filter((file) => file.kind === "Other" || file.kind === "Text").length;
        const said = [files.length === 1 ? "1 file" : `${files.length} files`];
        if (notes > 0) said.push(`${notes} of them ${notes === 1 ? "a note" : "notes"}`);
        if (others > 0) {
            said.push(`${others} of them ${others === 1 ? "another file" : "other files"}`);
        }
        return said.join(", ");
    }

    // Whether the picked files, those inside picked folders and the selection are still what
    // they were when the question counted them.
    private async unchanged(
        repoId: string,
        entries: TreeEntry[],
        before: TreeEntry[],
        held?: HeldSelection,
    ): Promise<boolean> {
        const now = await this.services.api.listTree(repoId);
        const contents = (tree: TreeEntry[]) =>
            tree
                .map((one) => one.path)
                .filter((path) =>
                    entries.some(
                        (entry) => path === entry.path || path.startsWith(`${entry.path}/`),
                    ),
                )
                .sort()
                .join("\n");
        if (contents(now) !== contents(before)) return false;
        if (!held) return true;
        const picked = entries.map((entry) => entry.path).sort();
        return picked.join("\n") === [...held.paths()].sort().join("\n");
    }

    private static unreadOf(previews: RenamePreview[]): RenamePreview["unread"] {
        const all = previews.flatMap((preview) => preview.unread);
        return [...new Map(all.map((note) => [note.path, note])).values()];
    }

    async saved(repoId: string): Promise<boolean> {
        try {
            await this.services.flushes.flushRepo(repoId);
            return true;
        } catch {
            this.services.overlays.toast.show("Could not save. Nothing was changed.");
            return false;
        }
    }

    // The error can name a path, so only the repo is logged.
    async attempt(message: string, repoId: string, action: () => Promise<unknown>): Promise<void> {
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

    // With several notebooks the question says which one gets it.
    private async askName(action: string, repoId: string): Promise<string | null> {
        const repos = get(this.services.repos.repos);
        const name = repos.length > 1 ? repos.find((repo) => repo.id === repoId)?.name : undefined;
        const title = name ? `${action} in ${name}` : action;
        const typed = await this.services.overlays.prompt.ask({ title, value: "", action });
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

    // True, and said so, when a note that would have to change cannot be changed, so that the
    // person knows which one to unlock. A note that stays where it is is named first.
    private lockedBy(previews: RenamePreview[], done = "moved"): boolean {
        const locked = previews.flatMap((preview) => preview.locked);
        if (locked.length === 0) return false;
        const moving = previews.map((preview) => preview.from);
        const stays = locked.find((path) => !FileActions.within(path, moving));
        const path = stays ?? locked[0];
        const name = EntryLook.label(path.slice(path.lastIndexOf("/") + 1));
        const why = stays ? "links to this file" : "its own links would change";
        this.services.overlays.toast.show(
            `${name} is read-only and ${why}, so nothing was ${done}.`,
        );
        return true;
    }

    private pastUnread(preview: RenamePreview, action: string, them = "it"): Promise<boolean> {
        const names = preview.unread.map((note) => note.path).join(", ");
        const linking = preview.notes
            ? `${FileActions.linking(preview.notes, preview.links, them)} `
            : "";
        return this.services.overlays.confirm.ask({
            title: `${action} anyway?`,
            body: `${linking}Folium cannot read these notes, so their links stay as they are: ${names}`,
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

    // Undo of a move of several, the last one first.
    private async backAll(
        repoId: string,
        done: { preview: RenamePreview; kind: TreeEntry["kind"] }[],
        word?: string,
    ): Promise<void> {
        if (!(await this.saved(repoId))) return;
        await this.attempt("Could not undo.", repoId, async () => {
            const previews: RenamePreview[] = [];
            const moved: TreeEntry[] = [];
            for (const { preview, kind } of [...done].reverse()) {
                const { from, to } = preview;
                try {
                    previews.push(await this.services.api.renamePreview(repoId, to, from));
                    const name = to.slice(to.lastIndexOf("/") + 1);
                    const entry = { path: to, name, kind };
                    moved.push({ ...entry, modified_ms: 0, note_count: 0, ignored: false });
                } catch {
                    await warn("a file of several was not moved back", { repo_id: repoId });
                }
            }
            const unread = FileActions.unreadOf(previews);
            if (unread.length > 0) {
                const tree = await this.services.api.listTree(repoId);
                const notes = await this.linkingNotes(repoId, moved, tree);
                const all = {
                    from: "",
                    to: "",
                    notes,
                    links: notes,
                    others: [],
                    locked: [],
                    unread,
                };
                if (!(await this.pastUnread(all, "Undo", FileActions.them(moved)))) return;
            }
            let back = 0;
            for (const preview of previews) {
                try {
                    await this.relocate(repoId, preview);
                    back += 1;
                } catch {
                    await warn("a file of several was not moved back", { repo_id: repoId });
                }
            }
            const failed = done.length - back;
            if (failed > 0) {
                this.services.overlays.toast.show(
                    `Could not move ${MovedText.count(failed, word)} back.`,
                );
            }
        });
    }

    private async restoreAll(
        items: { repoId: string; id: string; path: string }[],
        word?: string,
    ): Promise<void> {
        let failed = 0;
        let renamed = 0;
        for (const { repoId, id, path } of items) {
            try {
                if ((await this.services.api.restoreTrash(repoId, id)) !== path) renamed += 1;
            } catch {
                failed += 1;
                await warn("a file of several was not restored", { repo_id: repoId });
            }
        }
        for (const repoId of new Set(items.map((item) => item.repoId))) {
            await this.services.tree.load(repoId);
        }
        const said: string[] = [];
        if (failed > 0) said.push(`Could not bring ${MovedText.count(failed, word)} back.`);
        if (renamed > 0) {
            const files = renamed === 1 ? "1 file" : `${renamed} files`;
            said.push(`${files} came back under another name.`);
        }
        if (said.length > 0) this.services.overlays.toast.show(said.join(" "));
    }

    // The question for files of more than one notebook, which names them.
    private deleteFrom(repoIds: string[], files: TreeEntry[]): string {
        const names = get(this.services.repos.repos)
            .filter((repo) => repoIds.includes(repo.id))
            .map((repo) => repo.name);
        const where = names.length === 2 ? names.join(" and ") : `${names.length} notebooks`;
        const [count, ...kinds] = FileActions.holding(files).split(", ");
        const among = kinds.length > 0 ? ` (${kinds.join(", ")})` : "";
        return `Delete ${count} from ${where}${among}?`;
    }

    // The notes outside the entries that link to them or to a file inside them.
    private async linkingNotes(
        repoId: string,
        entries: TreeEntry[],
        tree: TreeEntry[],
    ): Promise<number> {
        const roots = entries.map((entry) => entry.path);
        const files = FileActions.filesOf(entries, tree);
        const answers = await Promise.all(
            files.map((file) => this.services.api.noteLinks(repoId, file.path)),
        );
        const from = answers.flatMap((links) => links.incoming.map((link) => link.from_path));
        return new Set(from.filter((path) => !FileActions.within(path, roots))).size;
    }

    // Whether the path is one of these, or inside one of them.
    static within(path: string, roots: string[]): boolean {
        return roots.some((root) => path === root || path.startsWith(`${root}/`));
    }
}
