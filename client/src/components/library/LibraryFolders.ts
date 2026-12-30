import { CodeLanguage } from "../../js/app/code/CodeLanguage";
import type { ArtifactItem, EntryKind, SetLook } from "../../js/bindings";
import { TabLook } from "../shell/TabLook";
import { ArtifactSets } from "./ArtifactSets";
import type { LibraryEntry } from "./LibraryEntry";
import type { LibraryRow } from "./LibraryRow";
import type { LibraryView } from "./LibraryView";

/** How the library groups its files. The pictures of all notes are one folder. */
export class LibraryFolders {
    static readonly ATTACHMENTS = ".attachments";

    // One collator for every comparison: a new one for each is slow in a long list.
    private static readonly ORDER = new Intl.Collator(undefined, {
        numeric: true,
        sensitivity: "base",
    });

    // The characters that the place of a folder has on its button.
    private static readonly LONGEST = 28;

    static folder(path: string): string {
        const parts = path.split("/").slice(0, -1);
        return parts.includes(LibraryFolders.ATTACHMENTS)
            ? LibraryFolders.ATTACHMENTS
            : parts.join("/");
    }

    static folderName(folder: string): string {
        if (folder === LibraryFolders.ATTACHMENTS) return "Attachments";
        return folder.slice(folder.lastIndexOf("/") + 1);
    }

    // The folder with its parents. A long one loses its first folders, never the last one.
    static place(folder: string): string {
        if (folder === LibraryFolders.ATTACHMENTS) return "Attachments";
        const names = folder.split("/");
        let place = names.join(" / ");
        for (let from = 1; from < names.length && place.length > LibraryFolders.LONGEST; from++) {
            place = ["…", ...names.slice(from)].join(" / ");
        }
        return place;
    }

    // The name, the folders that hold it and how many files it has, for a screen reader.
    static spoken(name: string, folder: string, count: number): string {
        const parents = folder.split("/").slice(0, -1).join(", ");
        const files = `${count} ${count === 1 ? "file" : "files"}`;
        return [name, ...(parents ? [`in ${parents}`] : []), files].join(", ");
    }

    // The name without the ending that says what the file is, and the note that it belongs to.
    static title(path: string): string {
        const name = TabLook.name(path).replace(/(.)\.(png|jpe?g|gif|webp|svg|avif|pdf)$/i, "$1");
        const note = LibraryFolders.note(path);
        return note ? `${name} · ${note}` : name;
    }

    // The note whose attachments folder holds the file, as `.attachments/Note.md/leaf.png`.
    private static note(path: string): string | null {
        const parts = path.split("/");
        const at = parts.lastIndexOf(LibraryFolders.ATTACHMENTS);
        const folder = at >= 0 && at + 2 < parts.length ? parts[at + 1] : "";
        return /.\.md$/i.test(folder) ? folder.slice(0, -3) : null;
    }

    // A text file with a language. Other text files show nowhere in the library.
    static isCode(item: ArtifactItem): boolean {
        if (item.kind !== "Text") return false;
        return CodeLanguage.of(item.path.slice(item.path.lastIndexOf("/") + 1)) !== null;
    }

    // The files that a filter chooses from: the code files, or all that is no text file.
    static of(items: ArtifactItem[], kind: LibraryView["kind"]): ArtifactItem[] {
        return kind === "Text"
            ? items.filter((item) => LibraryFolders.isCode(item))
            : items.filter((item) => item.kind !== "Text");
    }

    // Whether the folder has a file of this filter, at any depth.
    static holds(items: ArtifactItem[], folder: string, kind: LibraryView["kind"]): boolean {
        return LibraryFolders.of(items, kind).some(
            (item) =>
                (kind === "all" || item.kind === kind) &&
                LibraryFolders.within(LibraryFolders.folder(item.path), folder),
        );
    }

    // Whether `folder` is `chosen` or below it. Every folder is below the empty one.
    private static within(folder: string, chosen: string): boolean {
        return !chosen || folder === chosen || folder.startsWith(`${chosen}/`);
    }

    // `keys` holds the paths that the words of the view find. Null without words.
    static show(
        items: ArtifactItem[],
        view: LibraryView,
        sets: Record<string, SetLook | undefined> = {},
        keys: Set<string> | null = null,
    ): LibraryEntry[] {
        const within = (folder: string) => LibraryFolders.within(folder, view.folder);
        const ofKind = (item: ArtifactItem) => view.kind === "all" || item.kind === view.kind;
        const found = (item: ArtifactItem) => keys === null || keys.has(item.path);
        return ArtifactSets.group(LibraryFolders.of(items, view.kind), sets, view.folder)
            .filter((entry) => {
                if (!ArtifactSets.isSet(entry)) {
                    const folder = LibraryFolders.folder(entry.path);
                    return ofKind(entry) && within(folder) && found(entry);
                }
                // A set is found by a file of the chosen kind.
                return within(entry.path) && entry.files.filter(ofKind).some(found);
            })
            .sort((a, b) =>
                view.sort === "changed"
                    ? b.modified_ms - a.modified_ms || LibraryFolders.compare(a.path, b.path)
                    : LibraryFolders.compare(a.name, b.name),
            );
    }

    // All artifacts, then each folder with its folders and files, then the attachments.
    static rows(items: ArtifactItem[]): LibraryRow[] {
        const files = new Map<string, ArtifactItem[]>();
        // Each folder, with the number of files at any depth below it.
        const counts = new Map<string, number>();
        for (const item of items) {
            const folder = LibraryFolders.folder(item.path);
            const inside = files.get(folder);
            if (inside) inside.push(item);
            else files.set(folder, [item]);
            let above = "";
            for (const part of folder ? folder.split("/") : []) {
                above = above ? `${above}/${part}` : part;
                counts.set(above, (counts.get(above) ?? 0) + 1);
            }
        }
        const below = new Map<string, string[]>();
        for (const folder of counts.keys()) {
            if (folder === LibraryFolders.ATTACHMENTS) continue;
            const parent = folder.slice(0, Math.max(0, folder.lastIndexOf("/")));
            const children = below.get(parent);
            if (children) children.push(folder);
            else below.set(parent, [folder]);
        }
        const rows = [LibraryFolders.folderRow("All artifacts", "", 0, items.length)];
        const addFiles = (folder: string, depth: number) => {
            const inside = [...(files.get(folder) ?? [])];
            inside.sort((a, b) => LibraryFolders.compare(a.name, b.name));
            for (const item of inside) {
                rows.push(LibraryFolders.fileRow(item.path, item.kind, depth));
            }
        };
        const add = (parent: string, depth: number) => {
            const children = (below.get(parent) ?? []).sort(LibraryFolders.compare);
            for (const folder of children) {
                const count = counts.get(folder)!;
                const name = LibraryFolders.folderName(folder);
                rows.push(LibraryFolders.folderRow(name, folder, depth, count));
                add(folder, depth + 1);
                addFiles(folder, depth + 1);
            }
        };
        add("", 0);
        addFiles("", 0);
        const attached = files.get(LibraryFolders.ATTACHMENTS);
        if (attached) {
            const folder = LibraryFolders.ATTACHMENTS;
            rows.push(LibraryFolders.folderRow("Attachments", folder, 0, attached.length));
            addFiles(folder, 1);
        }
        return rows;
    }

    private static folderRow(
        label: string,
        path: string,
        depth: number,
        count: number,
    ): LibraryRow {
        const entry = {
            path,
            name: label,
            kind: "Folder" as const,
            modified_ms: 0,
            note_count: count,
            ignored: false,
        };
        return { label, depth, count, entry };
    }

    private static fileRow(path: string, kind: EntryKind, depth: number): LibraryRow {
        const label = LibraryFolders.title(path);
        const entry = { path, name: label, kind, modified_ms: 0, note_count: 0, ignored: false };
        return { label, depth, count: 0, entry };
    }

    static compare(a: string, b: string): number {
        return LibraryFolders.ORDER.compare(a, b);
    }
}
