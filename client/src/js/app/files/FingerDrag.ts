import type { Lift } from "../overlay/Lift";
import type { DragView } from "./DragView";
import type { FingerList } from "./FingerList";
import { MoveRequests } from "./MoveRequests";
import { TreeDrag } from "./TreeDrag";

/**
 * One row of a file list under a finger, from the lift to the drop. A finger gives no event to
 * the rows that it passes, so the page is asked what lies under it.
 */
export class FingerDrag implements Lift {
    private lifted = false;
    // Where the finger is, once it drags.
    private point: { x: number; y: number } | null = null;
    private over: DragView["over"];

    constructor(
        private readonly list: FingerList,
        private readonly path: string,
    ) {}

    start(): void {
        this.lifted = true;
        this.point = null;
        this.list.lift(this.path, this);
    }

    move(event: PointerEvent): void {
        if (!this.lifted) return;
        if (!this.point) {
            const entry = this.list.entry(this.path);
            if (!entry) return this.cancel();
            TreeDrag.shared.start(this.list.repoId, entry, "touch");
            this.list.carry(this);
        }
        this.point = { x: event.clientX, y: event.clientY };
        this.look();
    }

    // For rows that moved while the finger rests.
    again(): void {
        if (this.lifted && this.point) this.look();
    }

    drop(): void {
        if (!this.lifted || !this.point) return this.cancel();
        this.lifted = false;
        const entry = this.list.entry(this.path);
        if (TreeDrag.shared.put(this.point.x, this.point.y)) {
            this.list.put();
        } else if (this.over === "bar" && entry) {
            this.list.put();
            MoveRequests.shared.ask({ repoId: this.list.repoId, entries: [entry] });
        } else {
            // The folder that the label names, also when the rows have moved since.
            this.list.take(TreeDrag.shared.to);
        }
    }

    cancel(): void {
        if (!this.lifted) return;
        this.lifted = false;
        this.list.put();
    }

    private look(): void {
        const { x, y } = this.point!;
        const hit = document.elementFromPoint(x, y);
        const repo = CSS.escape(this.list.repoId);
        let folder: string | null | undefined;
        this.over = undefined;
        if (hit?.closest("[data-drop-bar]")) {
            this.over = "bar";
        } else if (hit?.closest(`[data-notebook-row="${repo}"]`)) {
            this.over = "notebook";
            folder = null;
        } else if (hit?.closest(`[role="tree"][data-repo="${repo}"]`)) {
            const path = hit.closest<HTMLElement>("[data-path]")?.dataset.path;
            // Below the rows is the top of the notebook.
            folder = path === undefined ? null : this.list.folderAt(path);
        }
        this.list.aim(x, y, folder, this.over);
        this.list.scroll(x, y);
    }
}
