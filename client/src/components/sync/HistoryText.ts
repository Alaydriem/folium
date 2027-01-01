import type { FileChange, HistoryFile } from "../../js/bindings";

export class HistoryText {
    private static readonly CHANGES: Record<FileChange, string> = {
        Added: "Added",
        Modified: "Changed",
        Deleted: "Deleted",
        Renamed: "Renamed",
    };

    private static readonly DAY_MS = 86_400_000;
    private static readonly KEPT_DAYS = 30;

    // A deleted file stays for 30 days.
    static left(deletedMs: number, nowMs: number): string {
        const gone = Math.floor((nowMs - deletedMs) / HistoryText.DAY_MS);
        const days = Math.max(0, HistoryText.KEPT_DAYS - gone);
        return `${days} ${days === 1 ? "day" : "days"} left`;
    }

    // What a sync did, as the row of the file says it. Only a note has a number of lines, and 0
    // for a renamed file says that only its name changed.
    static change(file: HistoryFile): string {
        const page = HistoryText.page(file);
        if (!page) return HistoryText.CHANGES[file.change];
        if (file.change === "Added") return page === "note" ? "New note" : "New page";
        if (file.lines) return file.lines === 1 ? "1 line changed" : `${file.lines} lines changed`;
        if (file.change === "Renamed" && file.lines === 0) return "Renamed";
        return page === "note" ? "Changed" : "Page changed";
    }

    // Which change page the file has: none for other files, and none for a deleted one.
    static page(file: HistoryFile): "note" | "page" | null {
        return file.change === "Deleted" ? null : HistoryText.kind(file.path);
    }

    static kind(path: string): "note" | "page" | null {
        if (/\.(md|markdown)$/i.test(path)) return "note";
        // A page in a hidden folder does not run, so there is nothing to show of it.
        const hidden = path.split("/").some((part) => part.startsWith("."));
        return !hidden && /\.html?$/i.test(path) ? "page" : null;
    }

    static path(file: HistoryFile): string {
        return file.from ? `${file.from} to ${file.path}` : file.path;
    }

    // A deleted file comes back with the text that it had before.
    static restore(file: HistoryFile): string {
        return file.change === "Deleted" ? "Bring back" : "Restore this version";
    }
}
