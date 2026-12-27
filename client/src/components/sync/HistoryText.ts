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

    static change(file: HistoryFile): string {
        return HistoryText.CHANGES[file.change];
    }

    static path(file: HistoryFile): string {
        return file.from ? `${file.from} to ${file.path}` : file.path;
    }

    // A deleted file comes back with the text that it had before.
    static restore(file: HistoryFile): string {
        return file.change === "Deleted" ? "Bring back" : "Restore this version";
    }
}
