import { FolderCut } from "./FolderCut";
import type { FolderRow } from "./FolderRow";

/** The open folder whose rows are at the top of the view, and how far down in it the view is. */
export class FolderInView {
    constructor(
        readonly path: string,
        // The folders above it, the outermost first.
        readonly above: string[],
        // The first file in view, from 1, among the files of the folder.
        readonly at: number,
        readonly files: number,
        // Set while the folder is open short.
        readonly cut?: true,
    ) {}

    // `first` is the first row in view. Null when that row is at the top of the notebook.
    static of(rows: FolderRow[], first: number): FolderInView | null {
        const top = rows[first];
        if (!top) return null;
        const path = "line" in top ? FolderCut.parent(top.line.entry.path) : top.folder;
        if (!path) return null;
        let before = 0;
        let files = 0;
        let cut: true | undefined;
        rows.forEach((row, index) => {
            let count = 0;
            if ("more" in row) {
                if (row.folder === path) {
                    count = row.more;
                    cut = true;
                }
            } else if ("line" in row && row.line.entry.kind !== "Folder") {
                count = FolderCut.parent(row.line.entry.path) === path ? 1 : 0;
            }
            files += count;
            if (index < first) before += count;
        });
        const parts = path.split("/");
        const above = parts.slice(1).map((_, index) => parts.slice(0, index + 1).join("/"));
        return new FolderInView(path, above, Math.min(before + 1, files), files, cut);
    }
}
