import { DroppedFiles } from "./DroppedFiles";
import { TreeDrag } from "./TreeDrag";

/**
 * Keeps a dropped file from taking the place of the app. A file that no part of the page takes is
 * refused, and a picture of the page itself is not dragged, because it would come in as a new file.
 * While a file or a row is dragged, the root element has `data-dragging`.
 */
export class DropGuard {
    // The browser sends `dragover` many times in a second, also when the pointer rests.
    private static readonly QUIET_MS = 1000;
    private static readonly ends = new Set<() => void>();

    /**
     * Calls `run` when a drag of a file or a row is over, also when the browser does not say so to
     * the place under the pointer, as after Escape. For a drop it comes before the place gets it.
     */
    static onEnd(run: () => void): () => void {
        DropGuard.ends.add(run);
        return () => void DropGuard.ends.delete(run);
    }

    /** Gives the call that takes the guard away. */
    static attach(target: Window): () => void {
        const root = target.document.documentElement;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const end = () => {
            clearTimeout(timer);
            if (!root.hasAttribute("data-dragging")) return;
            root.removeAttribute("data-dragging");
            for (const run of DropGuard.ends) run();
        };
        const follow = (event: DragEvent) => {
            if (!DroppedFiles.has(event.dataTransfer) && !TreeDrag.shared.current) return;
            root.setAttribute("data-dragging", "");
            clearTimeout(timer);
            timer = setTimeout(end, DropGuard.QUIET_MS);
        };
        // Only the edge of the window has nothing on its other side.
        const leave = (event: DragEvent) => {
            if (!event.relatedTarget) end();
        };
        const start = (event: DragEvent) => {
            if ((event.target as Element).localName === "img") event.preventDefault();
        };
        const refuse = (event: DragEvent) => {
            if (event.defaultPrevented || !DroppedFiles.has(event.dataTransfer)) return;
            event.preventDefault();
            event.dataTransfer!.dropEffect = "none";
        };

        const early = { capture: true };
        target.addEventListener("dragenter", follow, early);
        target.addEventListener("dragover", follow, early);
        target.addEventListener("dragleave", leave, early);
        target.addEventListener("drop", end, early);
        target.addEventListener("dragend", end, early);
        target.addEventListener("dragstart", start);
        target.addEventListener("dragover", refuse);
        target.addEventListener("drop", refuse);
        return () => {
            end();
            target.removeEventListener("dragenter", follow, early);
            target.removeEventListener("dragover", follow, early);
            target.removeEventListener("dragleave", leave, early);
            target.removeEventListener("drop", end, early);
            target.removeEventListener("dragend", end, early);
            target.removeEventListener("dragstart", start);
            target.removeEventListener("dragover", refuse);
            target.removeEventListener("drop", refuse);
        };
    }
}
