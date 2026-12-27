import type { IconName } from "../look/parts/IconName";
import type { TabKind } from "./TabKind";
import type { TabTarget } from "./TabTarget";

export class TabLook {
    private static readonly SCREENS: Partial<Record<TabKind, [string, IconName]>> = {
        graph: ["Graph", "graph"],
        library: ["Artifacts", "library"],
        sync: ["Sync", "sync"],
        repos: ["Repos", "settings"],
        history: ["Sync history", "clock"],
    };

    static label(target: TabTarget | null): string {
        if (!target) return "New tab";
        return TabLook.SCREENS[target.kind]?.[0] ?? TabLook.name(target.path ?? "");
    }

    static icon(target: TabTarget | null): IconName {
        if (!target) return "note";
        const screen = TabLook.SCREENS[target.kind]?.[1];
        if (screen) return screen;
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
