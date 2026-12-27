import type { DeletionQuestion, IgnoreRule, SyncState } from "../../js/bindings";
import { RelativeAge } from "../look/parts/RelativeAge";
import type { FolderRow } from "./FolderRow";
import type { Headline } from "./Headline";

/** The words of the Sync tab. */
export class SyncText {
    static count(value: number): string {
        return value.toLocaleString("en-US");
    }

    static files(value: number): string {
        return `${SyncText.count(value)} ${value === 1 ? "file" : "files"}`;
    }

    static size(bytes: number): string {
        if (bytes < 1000) return `${bytes} B`;
        const units = ["KB", "MB", "GB", "TB"];
        let value = bytes / 1000;
        let unit = 0;
        while (value >= 1000 && unit < units.length - 1) {
            value /= 1000;
            unit += 1;
        }
        return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
    }

    static deletionTitle(question: DeletionQuestion): string {
        const files = SyncText.files(question.count);
        return question.incoming
            ? `Changes from another device would remove ${files}`
            : `This sync would remove ${files}`;
    }

    static deletionBody(question: DeletionQuestion): string {
        const start = question.incoming
            ? "Nothing has changed on this computer."
            : "Nothing has been sent.";
        const there = question.still_on_disk;
        if (there === 0) return start;
        const found =
            `${SyncText.count(there)} of these files ${there === 1 ? "is" : "are"} still on ` +
            "this computer in other folders";
        const hidden = question.rule
            ? ", but an ignore rule hides at least one of those folders from git."
            : ".";
        return `${start} ${found}${hidden}`;
    }

    static folderName(folder: string): string {
        return folder ? folder.split("/").join(" / ") : "Top of the repo";
    }

    static folders(question: DeletionQuestion): FolderRow[] {
        return [...question.folders]
            .sort((a, b) => b.count - a.count || a.folder.localeCompare(b.folder))
            .map((row) => ({
                name: SyncText.folderName(row.folder),
                count: SyncText.count(row.count),
            }));
    }

    // The global file is the one that Rust names by its full path.
    static ruleLead(rule: IgnoreRule): string {
        const global = rule.file.startsWith("/") || /^[a-z]:/i.test(rule.file);
        const file = global ? "your global .gitignore" : rule.file;
        return `The rule is on line ${rule.line} of ${file}:`;
    }

    // What the top of the tab says when no question takes that place.
    static headline(state: SyncState, nowMs: number): Headline {
        switch (state.kind) {
            case "Off":
                return {
                    title: "Sync is off",
                    message:
                        "Turn it on in Repos. Folium then commits and pushes every changed file.",
                };
            case "Idle":
                return {
                    title:
                        state.at_ms === null
                            ? "Not synced yet"
                            : `Synced ${RelativeAge.ago(state.at_ms, nowMs)}`,
                    message: "Nothing waits for you.",
                };
            case "Running":
                return { title: "Syncing", message: "" };
            case "Offline":
                return {
                    title: "Offline",
                    message: "The server cannot be reached. Folium tries again.",
                };
            case "Paused":
                return { title: "Sync is paused", message: state.reason };
            case "Failed":
                return { title: "Sync failed", message: state.message };
            case "NeedsYou":
                return { title: "Sync needs you", message: "" };
        }
    }
}
