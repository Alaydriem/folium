import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { FlushRegistry } from "../../../components/shell/FlushRegistry";
import { EmbedLine } from "../editor/EmbedLine";
import type { Overlays } from "../overlay/Overlays";
import type { ToastAction } from "../overlay/ToastAction";
import type { Api } from "../services/Api";
import type { AddedLink } from "./AddedLink";
import { DroppedFiles } from "./DroppedFiles";
import { ImportLimits } from "./ImportLimits";
import type { IncomingFile } from "./IncomingFile";

/** Adds files from outside to a repo, one at a time, and tells the person how it went. */
export class FileImporter {
    private static readonly PROGRESS_MS = 1000;

    private readonly limits: ImportLimits;

    constructor(
        private readonly api: Api,
        private readonly overlays: Overlays,
        private readonly flushes: FlushRegistry,
    ) {
        this.limits = new ImportLimits(overlays.confirm);
    }

    /** A `folder` of `null` is the top of the repo. Gives the paths of the new files. */
    async toFolder(
        repoId: string,
        folder: string | null,
        files: IncomingFile[],
    ): Promise<string[]> {
        if (files.length === 0) {
            this.overlays.toast.show(
                "There is nothing to add. Names with a dot first are left out.",
            );
            return [];
        }
        const made = new Map<object, string>();
        const loose: string[] = [];
        const { done, message } = await this.each(repoId, files, async (one, file, bytes) => {
            let target = folder;
            if (one.root) {
                target =
                    made.get(one.root) ?? (await this.api.addFolder(repoId, folder, one.root.name));
                made.set(one.root, target);
            }
            const path = await this.api.addFile(repoId, target, one.within, file.name, bytes);
            if (!one.root) loose.push(path);
            return path;
        });

        const entries = [...made.values(), ...loose];
        const undo: ToastAction | undefined =
            entries.length > 0
                ? { label: "Undo", run: () => void this.remove(repoId, entries) }
                : undefined;
        const name = done[0]?.slice(done[0].lastIndexOf("/") + 1);
        const added = done.length === 1 ? `Added ${name}` : `Added ${done.length} files`;
        if (message) this.overlays.toast.show(message, undo);
        else if (done.length > 0) this.overlays.toast.show(added, undo);
        return done;
    }

    /** Saves the files where a note keeps them, and gives a link for each one that was saved. */
    async toNote(repoId: string, notePath: string, files: File[]): Promise<AddedLink[]> {
        const incoming = DroppedFiles.of(files);
        const { done, message } = await this.each(repoId, incoming, async (_, file, bytes) => {
            const name = file.name || "image.png";
            const added = await this.api.addAttachment(repoId, notePath, name, bytes);
            const embeds = EmbedLine.parse(added.insert) !== null;
            return { path: added.path, insert: added.insert, embeds };
        });
        if (message) this.overlays.toast.show(message);
        return done;
    }

    // The message is `null` when every file was added.
    private async each<T>(
        repoId: string,
        files: IncomingFile[],
        add: (one: IncomingFile, file: File, bytes: Uint8Array) => Promise<T>,
    ): Promise<{ done: T[]; message: string | null }> {
        const { taken, tooLarge } = await this.limits.choose(files);
        const done: T[] = [];
        let current = 0;
        const progress = setInterval(
            () => this.overlays.toast.show(`Adding ${current} of ${taken.length}`),
            FileImporter.PROGRESS_MS,
        );
        try {
            for (const one of taken) {
                current += 1;
                try {
                    if (!one.file) continue;
                    const bytes = new Uint8Array(await one.file.arrayBuffer());
                    done.push(await add(one, one.file, bytes));
                } catch {
                    // The error can name the file, so the log gets only the count below.
                }
            }
        } finally {
            clearInterval(progress);
        }

        const total = taken.length + tooLarge;
        const failed = total - done.length;
        if (failed === 0) return { done, message: null };
        await warn("files were not added", { repo_id: repoId, count: failed });
        return { done, message: FileImporter.failure(failed, total, tooLarge) };
    }

    private static failure(failed: number, total: number, tooLarge: number): string {
        const count =
            total === 1
                ? "This file was not added."
                : `${failed} of ${total} files were not added.`;
        return tooLarge > 0 ? `${count} Copy a file over 200 MB into the notebook folder.` : count;
    }

    private async remove(repoId: string, entries: string[]): Promise<void> {
        try {
            await this.flushes.flushRepo(repoId);
        } catch {
            this.overlays.toast.show("Could not save. Nothing was changed.");
            return;
        }
        let failed = 0;
        for (const path of entries) {
            try {
                await this.api.deleteEntry(repoId, path);
            } catch {
                failed += 1;
            }
        }
        if (failed === 0) return;
        this.overlays.toast.show("Could not undo.");
        await warn("added files were not taken away", { repo_id: repoId, count: failed });
    }
}
