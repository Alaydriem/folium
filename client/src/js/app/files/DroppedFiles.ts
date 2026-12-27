import type { IncomingFile } from "./IncomingFile";

/** The files and folders that a drop or a paste holds. A name that starts with a dot is left out. */
export class DroppedFiles {
    static has(data: DataTransfer | null): boolean {
        return Array.from(data?.types ?? []).includes("Files");
    }

    /** Has an answer only in the drop itself: the browser hides the entries before it. */
    static hasFolder(data: DataTransfer): boolean {
        return DroppedFiles.items(data).some((item) => item.webkitGetAsEntry()?.isDirectory);
    }

    static of(files: File[]): IncomingFile[] {
        return files.map((file) => ({ file, root: null, within: [] }));
    }

    /** The browser empties `data` after the event, so everything is taken before the first wait. */
    static async read(data: DataTransfer): Promise<IncomingFile[]> {
        const taken = DroppedFiles.items(data).map((item) => ({
            entry: item.webkitGetAsEntry(),
            file: item.getAsFile(),
        }));
        if (taken.length === 0) return DroppedFiles.of(DroppedFiles.shown(Array.from(data.files)));

        const found: IncomingFile[] = [];
        for (const { entry, file } of taken) {
            if (entry?.isDirectory) {
                if (entry.name.startsWith(".")) continue;
                const root = { name: entry.name };
                await DroppedFiles.walk(entry as FileSystemDirectoryEntry, root, [], found);
            } else if (!(entry ?? file)?.name.startsWith(".")) {
                found.push({ file, root: null, within: [] });
            }
        }
        return found;
    }

    private static items(data: DataTransfer): DataTransferItem[] {
        return Array.from(data.items ?? []).filter((item) => item.kind === "file");
    }

    private static shown(files: File[]): File[] {
        return files.filter((file) => !file.name.startsWith("."));
    }

    private static async walk(
        folder: FileSystemDirectoryEntry,
        root: { readonly name: string },
        within: string[],
        found: IncomingFile[],
    ): Promise<void> {
        let entries: FileSystemEntry[];
        try {
            entries = await DroppedFiles.entries(folder);
        } catch {
            found.push({ file: null, root, within });
            return;
        }
        for (const entry of entries) {
            if (entry.name.startsWith(".")) continue;
            if (entry.isDirectory) {
                const inside = [...within, entry.name];
                await DroppedFiles.walk(entry as FileSystemDirectoryEntry, root, inside, found);
            } else {
                const file = await DroppedFiles.file(entry as FileSystemFileEntry);
                found.push({ file, root, within });
            }
        }
    }

    // One read gives 100 entries at most. An empty one is the end.
    private static async entries(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
        const reader = folder.createReader();
        const all: FileSystemEntry[] = [];
        for (;;) {
            const some = await new Promise<FileSystemEntry[]>((done, failed) =>
                reader.readEntries(done, failed),
            );
            if (some.length === 0) return all;
            all.push(...some);
        }
    }

    private static file(entry: FileSystemFileEntry): Promise<File | null> {
        return new Promise((done) => entry.file(done, () => done(null)));
    }
}
