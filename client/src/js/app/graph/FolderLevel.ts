import { GraphScene } from "./GraphScene";
import type { SceneNode } from "./SceneNode";

/**
 * One folder with the folders and notes that are directly in it. A folder that is gone gives the
 * nearest one above it that has notes. A folder that holds one folder and no notes gives that one,
 * unless exactly this folder is wanted.
 */
export class FolderLevel {
    readonly folder: string;
    // The notes of each folder at this level, at all levels below it.
    readonly folders = new Map<string, SceneNode[]>();
    readonly notes: SceneNode[] = [];

    constructor(all: SceneNode[], wanted: string, exact = false) {
        let folder = wanted;
        while (folder && !all.some((note) => FolderLevel.#holds(folder, note))) {
            folder = folder.slice(0, Math.max(0, folder.lastIndexOf("/")));
        }
        this.#read(all, folder);
        while (!exact && this.notes.length === 0 && this.folders.size === 1) {
            [folder] = this.folders.keys();
            this.#read(all, folder);
        }
        this.folder = folder;
    }

    static #holds(folder: string, note: SceneNode): boolean {
        return folder === "" || GraphScene.isUnder(note.folder, [folder]);
    }

    holds(note: SceneNode): boolean {
        return FolderLevel.#holds(this.folder, note);
    }

    // The folder at this level that a note is below. Null for a note directly in this folder.
    folderOf(note: SceneNode): string | null {
        return FolderLevel.#below(this.folder, note);
    }

    static #below(folder: string, note: SceneNode): string | null {
        if (note.folder === folder) return null;
        const start = folder ? folder.length + 1 : 0;
        const end = note.folder.indexOf("/", start);
        return end < 0 ? note.folder : note.folder.slice(0, end);
    }

    #read(all: SceneNode[], folder: string): void {
        this.folders.clear();
        this.notes.length = 0;
        for (const note of all) {
            if (!FolderLevel.#holds(folder, note)) continue;
            const below = FolderLevel.#below(folder, note);
            const notes = below === null ? this.notes : this.folders.get(below);
            if (notes) notes.push(note);
            else this.folders.set(below as string, [note]);
        }
    }
}
