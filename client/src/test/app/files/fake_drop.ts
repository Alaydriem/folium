/** The data of a drop. Like the browser, it is empty as soon as the event is over. */
export class FakeDrop {
    readonly data: DataTransfer;
    private over = false;

    constructor(...entries: FileSystemEntry[]) {
        const items = entries.map((entry) => ({
            kind: "file",
            type: "",
            webkitGetAsEntry: () => (this.over ? null : entry),
            getAsFile: () => (this.over ? null : FakeDrop.content(entry)),
        }));
        this.data = {
            types: ["Files"],
            items,
            files: entries.map((entry) => FakeDrop.content(entry)),
            getData: () => "",
        } as unknown as DataTransfer;
        queueMicrotask(() => (this.over = true));
    }

    static file(name: string, text = name): FileSystemEntry {
        const content = new File([text], name);
        return FakeDrop.entry(name, false, {
            content,
            file: (done: (file: File) => void) => done(content),
        });
    }

    // A file that went away before it was read.
    static gone(name: string): FileSystemEntry {
        return FakeDrop.entry(name, false, {
            file: (_: unknown, failed: (error: Error) => void) => failed(new Error("gone")),
        });
    }

    static folder(name: string, inside: FileSystemEntry[]): FileSystemEntry {
        return FakeDrop.entry(name, true, {
            createReader: () => {
                let at = 0;
                return {
                    readEntries: (done: (some: FileSystemEntry[]) => void) => {
                        done(inside.slice(at, at + 100));
                        at += 100;
                    },
                };
            },
        });
    }

    private static content(entry: FileSystemEntry): File {
        return (entry as unknown as { content?: File }).content ?? new File([], entry.name);
    }

    private static entry(name: string, isDirectory: boolean, rest: object): FileSystemEntry {
        return { name, isDirectory, isFile: !isDirectory, ...rest } as unknown as FileSystemEntry;
    }
}
