import { FileActions } from "../../js/app/FileActions";
import { DroppedFiles } from "../../js/app/files/DroppedFiles";
import { PastedName } from "../../js/app/files/PastedName";
import { TreeDrag } from "../../js/app/files/TreeDrag";
import { TreePickActions } from "../../js/app/files/TreePickActions";
import type { ShellServices } from "./ShellServices";

/**
 * What the row of a notebook takes: a dragged row of that notebook and files from outside, both
 * to the top.
 */
export class NotebookDrop {
    constructor(
        private readonly services: ShellServices,
        private readonly repoId: string,
        // A gone folder takes nothing.
        private readonly takes: () => boolean,
    ) {}

    // True when a drop here does something.
    over(event: DragEvent): boolean {
        const files = DroppedFiles.has(event.dataTransfer);
        const moving = this.moving(event) !== null;
        if (!this.takes()) return false;
        if (moving) TreeDrag.shared.at(event.clientX, event.clientY, null, "notebook");
        if (!files && !moving) return false;
        event.preventDefault();
        if (files) event.dataTransfer!.dropEffect = "copy";
        return true;
    }

    drop(event: DragEvent): void {
        const data = event.dataTransfer;
        const from = this.takes() ? this.moving(event) : null;
        TreeDrag.shared.end();
        if (this.takes() && data && DroppedFiles.has(data)) {
            event.preventDefault();
            void this.add(data);
        } else if (from) {
            event.preventDefault();
            void new TreePickActions(this.services).drop(this.repoId, from, null);
        }
    }

    paste(event: ClipboardEvent): void {
        const data = event.clipboardData;
        if (!this.takes() || !data || !DroppedFiles.has(data)) return;
        event.preventDefault();
        void this.add(data, new Date());
    }

    // The file of this notebook that a drop moves to the top.
    private moving(event: DragEvent): string | null {
        const row = TreeDrag.shared.in(event.dataTransfer);
        if (row?.repoId !== this.repoId || !FileActions.canMove(row.path, null)) return null;
        return row.path;
    }

    // `pasted` is set for what the clipboard held.
    private async add(data: DataTransfer, pasted?: Date): Promise<void> {
        const [repoId, actions] = [this.repoId, new FileActions(this.services)];
        const files = await DroppedFiles.read(data);
        const named = pasted ? PastedName.of(files, pasted) : files;
        await actions.addIncoming(repoId, null, named);
        await this.services.opened.toggle(repoId, true);
    }
}
