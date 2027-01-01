import type { IconName } from "../look/parts/IconName";
import type { TabKind } from "./TabKind";
import type { TabTarget } from "./TabTarget";

export class TabLook {
    // A screen with no name of its own is named for its file.
    private static readonly SCREENS: Partial<Record<TabKind, [string | null, IconName]>> = {
        graph: ["Graph", "graph"],
        library: ["Artifacts", "library"],
        sync: ["Sync", "sync"],
        setup: ["Set up sync", "sync"],
        repos: ["Settings", "settings"],
        history: ["Sync history", "clock"],
        versions: [null, "clock"],
        change: ["Sync history", "clock"],
    };

    static label(target: TabTarget | null): string {
        if (!target) return "New tab";
        // A folder and a file of code keep the ending that their name has.
        if (target.kind === "set" || target.kind === "code") {
            return (target.path ?? "").split("/").pop() ?? "";
        }
        return TabLook.SCREENS[target.kind]?.[0] ?? TabLook.name(target.path ?? "");
    }

    static icon(target: TabTarget | null): IconName {
        if (!target) return "note";
        const screen = TabLook.SCREENS[target.kind]?.[1];
        if (screen) return screen;
        if (target.kind === "set") return "library";
        return target.kind === "artifact" || target.kind === "image" ? target.kind : "note";
    }

    // The file name, without the ending that a note or an artifact has.
    static name(path: string): string {
        return path.slice(path.lastIndexOf("/") + 1).replace(/(.)\.(md|html?)$/i, "$1");
    }

    // The folders above the file, as the line over its title shows them.
    static folders(path: string): string {
        return path.split("/").slice(0, -1).join(" / ");
    }
}
