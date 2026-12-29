import type { TreeEntry } from "../../js/bindings/TreeEntry";

/** Made-up entries of a garden notebook. */
export class PlantedEntries {
    // The notes "bed 01" to "bed NN" of a folder, "" for the top.
    static beds(folder: string, count: number): string[] {
        return Array.from({ length: count }, (_, at) => {
            const name = `bed ${String(at + 1).padStart(2, "0")}.md`;
            return folder ? `${folder}/${name}` : name;
        });
    }

    // Entries in the order of the paths. A path that ends in "/" is a folder, and a folder
    // above a path comes before it.
    static of(paths: string[]): TreeEntry[] {
        const entries = new Map<string, TreeEntry>();
        const add = (path: string, folder: boolean) => {
            if (entries.has(path)) return;
            entries.set(path, {
                path,
                name: path.slice(path.lastIndexOf("/") + 1),
                kind: folder ? "Folder" : "Note",
                modified_ms: 0,
                note_count: 0,
                ignored: false,
            });
        };
        for (const path of paths) {
            const parts = path.replace(/\/$/, "").split("/");
            parts.forEach((_, at) =>
                add(parts.slice(0, at + 1).join("/"), at < parts.length - 1 || path.endsWith("/")),
            );
        }
        return [...entries.values()];
    }
}
