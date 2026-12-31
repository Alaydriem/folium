import type { LookColor, LookData, LookIcon, SetLook } from "../bindings";

/** What one repo says about the look of its folders and notes. */
export class RepoLook {
    private hiddenPaths: ReadonlySet<string> | null = null;

    constructor(private readonly data: LookData) {}

    // The icon and the color each come from the nearest folder at or above the path that has one.
    folderOf(path: string): { icon: LookIcon | null; color: LookColor | null } {
        let icon: LookIcon | null = null;
        let color: LookColor | null = null;
        for (let end = path.length; end > 0 && !(icon && color);) {
            const folder = this.data.folders[path.slice(0, end)];
            icon ??= folder?.icon ?? null;
            color ??= folder?.color ?? null;
            end = path.lastIndexOf("/", end - 1);
        }
        return { icon, color };
    }

    // What the folder itself is set to, without what a folder above gives.
    ownOf(path: string): { icon: LookIcon | null; color: LookColor | null } {
        const folder = this.data.folders[path];
        return { icon: folder?.icon ?? null, color: folder?.color ?? null };
    }

    // The folders that the list of files leaves out. A path can name a folder that is gone.
    get hidden(): ReadonlySet<string> {
        this.hiddenPaths ??= new Set(
            Object.keys(this.data.folders).filter((path) => this.data.folders[path]?.hidden),
        );
        return this.hiddenPaths;
    }

    // Whether the path is a hidden folder or is in one.
    isHidden(path: string): boolean {
        for (let end = path.length; end > 0; end = path.lastIndexOf("/", end - 1)) {
            if (this.hidden.has(path.slice(0, end))) return true;
        }
        return false;
    }

    // The folder that gives the path its color.
    colorFolder(path: string): string | null {
        for (let end = path.length; end > 0; end = path.lastIndexOf("/", end - 1)) {
            const folder = path.slice(0, end);
            if (this.data.folders[folder]?.color) return folder;
        }
        return null;
    }

    isPinned(path: string): boolean {
        return this.data.pins.includes(path);
    }

    get pins(): readonly string[] {
        return this.data.pins;
    }

    coverOf(path: string): string | null {
        return this.data.covers[path] ?? null;
    }

    get sets(): Readonly<LookData["sets"]> {
        return this.data.sets;
    }

    setOf(path: string): SetLook | null {
        return this.data.sets[path] ?? null;
    }
}
