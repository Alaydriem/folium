import type { TreeLine } from "../../../components/shell/TreeLine";
import type { FolderRow } from "./FolderRow";

/** Opens a folder with many files short. Subfolders always show and do not count. */
export class FolderCut {
    // A folder with more files than this is cut.
    private static readonly LIMIT = 20;
    private static readonly SHOWN = 6;

    // The folder of a path, "" for the top of the notebook.
    static parent(path: string): string {
        return path.slice(0, Math.max(0, path.lastIndexOf("/")));
    }

    // The folder that shows all files so that `keep` shows: a cut would leave that file out.
    static opened(lines: TreeLine[], keep: string | null): string | null {
        if (keep === null) return null;
        const folder = FolderCut.parent(keep);
        let before = -1;
        let count = 0;
        for (const { entry } of lines) {
            if (entry.kind === "Folder" || FolderCut.parent(entry.path) !== folder) continue;
            if (entry.path === keep) before = count;
            count += 1;
        }
        return count > FolderCut.LIMIT && before >= FolderCut.SHOWN ? folder : null;
    }

    // `whole` holds the folders that show all files.
    static rows(lines: TreeLine[], whole: ReadonlySet<string>, keep: string | null): FolderRow[] {
        const files = new Map<string, number>();
        const kept = FolderCut.opened(lines, keep);
        for (const { entry } of lines) {
            if (entry.kind === "Folder") continue;
            const folder = FolderCut.parent(entry.path);
            files.set(folder, (files.get(folder) ?? 0) + 1);
        }
        const seen = new Map<string, number>();
        const rows: FolderRow[] = [];
        for (const line of lines) {
            const folder = FolderCut.parent(line.entry.path);
            const count = files.get(folder) ?? 0;
            const cut = count > FolderCut.LIMIT && folder !== kept && !whole.has(folder);
            if (line.entry.kind === "Folder" || !cut) {
                rows.push({ line });
                continue;
            }
            const before = seen.get(folder) ?? 0;
            seen.set(folder, before + 1);
            if (before >= FolderCut.SHOWN) continue;
            rows.push({ line });
            if (before === FolderCut.SHOWN - 1) {
                rows.push({ more: count - FolderCut.SHOWN, folder, depth: line.depth });
            }
        }
        return rows;
    }
}
