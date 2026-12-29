import type { TreeEntry } from "../../bindings";
import type { DragView } from "./DragView";
import type { FingerDrag } from "./FingerDrag";

/** The file list whose rows a finger drags. */
export interface FingerList {
    readonly repoId: string;
    entry(path: string): TreeEntry | undefined;
    // The folder that a drop on this row moves into.
    folderAt(path: string): string | null;
    lift(path: string, drag: FingerDrag): void;
    // The lifted row is being dragged now.
    carry(drag: FingerDrag): void;
    // Names the folder under the finger. Undefined where a drop does nothing.
    aim(x: number, y: number, folder: string | null | undefined, over?: DragView["over"]): void;
    scroll(x: number, y: number): void;
    // Moves the dragged row, unless `into` is undefined, and ends the drag.
    take(into: string | null | undefined): void;
    // Ends the drag with no move.
    put(): void;
}
