import { get, writable, type Readable } from "svelte/store";
import { LibraryFolders } from "../../../components/library/LibraryFolders";
import { EntryLook } from "../../../components/look/parts/EntryLook";
import type { TreeEntry } from "../../bindings";
import { AppStore } from "../services/AppStore";
import type { FileOrderChoice } from "./FileOrderChoice";

/** The order of the files in the lists of a notebook, as this device keeps it. */
export class FileOrder {
    private static readonly KEY = "file_order";
    private static readonly shown = writable<FileOrderChoice>("name");
    // What is chosen while the store is read wins over what the read gives.
    private static changes = 0;
    // Each tree as it was put in order, so that one that did not change is not compared again.
    private static readonly done = new WeakMap<
        TreeEntry[],
        Partial<Record<FileOrderChoice, TreeEntry[]>>
    >();

    static readonly value: Readable<FileOrderChoice> = { subscribe: FileOrder.shown.subscribe };

    static async kept(): Promise<FileOrderChoice> {
        const before = FileOrder.changes;
        const store = await AppStore.load();
        const found = (await store.get<unknown>(FileOrder.KEY)) === "changed" ? "changed" : "name";
        if (FileOrder.changes === before) FileOrder.shown.set(found);
        return found;
    }

    static async keep(choice: FileOrderChoice): Promise<void> {
        FileOrder.changes++;
        FileOrder.shown.set(choice);
        const store = await AppStore.load();
        await store.set(FileOrder.KEY, choice);
        await store.save();
    }

    // Folders first and by name. A name is compared as the list shows it, and two that count
    // as equal stay in the order that they came in.
    static sorted(entries: TreeEntry[], choice: FileOrderChoice): TreeEntry[] {
        const orders = FileOrder.done.get(entries) ?? {};
        FileOrder.done.set(entries, orders);
        return (orders[choice] ??= entries
            .map((entry) => ({
                entry,
                file: entry.kind === "Folder" ? 0 : 1,
                time: choice === "changed" && entry.kind !== "Folder" ? entry.modified_ms : 0,
                label: EntryLook.label(entry.name),
            }))
            .sort(
                (a, b) =>
                    a.file - b.file || b.time - a.time || LibraryFolders.compare(a.label, b.label),
            )
            .map(({ entry }) => entry));
    }

    // The files that a save has moved up in their folder, which is only in the order of the last
    // change.
    static movedUp(before: TreeEntry[] = [], after: TreeEntry[] = []): ReadonlySet<string> {
        if (before === after || get(FileOrder.shown) !== "changed") return new Set();
        const times = new Map(before.map((entry) => [entry.path, entry.modified_ms]));
        const newer = after.filter(
            ({ kind, path, modified_ms }) =>
                kind !== "Folder" && modified_ms > (times.get(path) ?? modified_ms),
        );
        return new Set(newer.map((entry) => entry.path));
    }
}
