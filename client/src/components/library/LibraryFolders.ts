import type { ArtifactItem, EntryKind } from "../../js/bindings";
import { TabLook } from "../shell/TabLook";
import type { LibraryRow } from "./LibraryRow";
import type { LibraryView } from "./LibraryView";

/** How the library groups its files. The pictures of all notes are one folder. */
export class LibraryFolders {
    static readonly ATTACHMENTS = ".attachments";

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

    static show(items: ArtifactItem[], view: LibraryView): ArtifactItem[] {
        const query = LibraryFolders.fold(view.query);
        return items
            .filter((item) => {
                const folder = LibraryFolders.folder(item.path);
                const text = `${LibraryFolders.title(item.path)}\n${folder}`;
                return (
                    (view.kind === "all" || item.kind === view.kind) &&
                    (!view.folder ||
                        folder === view.folder ||
                        folder.startsWith(`${view.folder}/`)) &&
                    LibraryFolders.fold(text).includes(query)
                );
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
        const folders = new Set<string>();
        for (const item of items) {
            const folder = LibraryFolders.folder(item.path);
            files.set(folder, [...(files.get(folder) ?? []), item]);
            const parts = folder ? folder.split("/") : [];
            parts.forEach((_, at) => folders.add(parts.slice(0, at + 1).join("/")));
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
            const children = [...folders]
                .filter(
                    (folder) =>
                        folder !== LibraryFolders.ATTACHMENTS &&
                        folder.slice(0, Math.max(0, folder.lastIndexOf("/"))) === parent,
                )
                .sort(LibraryFolders.compare);
            for (const folder of children) {
                const count = items.filter((item) =>
                    `${LibraryFolders.folder(item.path)}/`.startsWith(`${folder}/`),
                ).length;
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

    private static compare(a: string, b: string): number {
        return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
    }

    private static fold(text: string): string {
        return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    }
}
