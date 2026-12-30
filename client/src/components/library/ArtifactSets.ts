import type { ArtifactItem, SetLook } from "../../js/bindings";
import type { ArtifactSet } from "./ArtifactSet";
import type { LibraryEntry } from "./LibraryEntry";
import { LibraryFolders } from "./LibraryFolders";
import type { SetContents } from "./SetContents";

/** What the marked folders hold, and the order of their files. */
export class ArtifactSets {
    static isSet(entry: LibraryEntry): entry is ArtifactSet {
        return "files" in entry;
    }

    // Every file below the folder, at any depth. Attached pictures belong to their note, and
    // a set holds no text files.
    static inside(items: ArtifactItem[], folder: string): ArtifactItem[] {
        return items.filter(
            (item) =>
                item.kind !== "Text" &&
                item.path.startsWith(`${folder}/`) &&
                LibraryFolders.folder(item.path) !== LibraryFolders.ATTACHMENTS,
        );
    }

    // The items with each set in place of its files. `within` is the folder that the library
    // shows: inside a set the files show one by one.
    static group(
        items: ArtifactItem[],
        sets: Record<string, SetLook | undefined>,
        within = "",
    ): LibraryEntry[] {
        const marked = Object.keys(sets).filter((path) => path !== "");
        const holds = (set: string, path: string) => path.startsWith(`${set}/`);
        if (marked.some((set) => within === set || holds(set, within))) return items;
        const found: ArtifactSet[] = [];
        const taken = new Set<ArtifactItem>();
        for (const path of marked) {
            if (marked.some((other) => holds(other, path))) continue;
            const files = ArtifactSets.inside(items, path);
            // One file stays as it is.
            if (files.length < 2) continue;
            files.forEach((file) => taken.add(file));
            const modified_ms = files.reduce((last, file) => Math.max(last, file.modified_ms), 0);
            found.push({ path, name: LibraryFolders.folderName(path), modified_ms, files });
        }
        return [...items.filter((item) => !taken.has(item)), ...found];
    }

    // The files of the page: those at the top of the folder, then one group for each subfolder.
    static page(folder: string, files: ArtifactItem[]): SetContents {
        const folders = new Map<string, ArtifactItem[]>();
        for (const file of files) {
            const at = LibraryFolders.folder(file.path);
            const list = folders.get(at);
            if (list) list.push(file);
            else folders.set(at, [file]);
        }
        const sorted = (list: ArtifactItem[]) =>
            list.sort((a, b) =>
                LibraryFolders.compare(LibraryFolders.title(a.path), LibraryFolders.title(b.path)),
            );
        const groups = [...folders.keys()]
            .filter((path) => path !== folder)
            .sort(LibraryFolders.compare)
            .map((path) => ({
                path,
                label: path.slice(folder.length + 1).replaceAll("/", " / "),
                files: sorted(folders.get(path)!),
            }));
        return { top: sorted(folders.get(folder) ?? []), groups };
    }

    static order(folder: string, files: ArtifactItem[]): ArtifactItem[] {
        const { top, groups } = ArtifactSets.page(folder, files);
        return [...top, ...groups.flatMap((group) => group.files)];
    }

    // The chosen file, else the first page at the top, then a picture there, then any file.
    static cover(
        folder: string,
        files: ArtifactItem[],
        chosen: string | null,
    ): ArtifactItem | undefined {
        const { top } = ArtifactSets.page(folder, files);
        return (
            files.find((file) => file.path === chosen) ??
            top.find((file) => file.kind === "Artifact") ??
            top.find((file) => file.kind === "Image") ??
            ArtifactSets.order(folder, files)[0]
        );
    }
}
