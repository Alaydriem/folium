import type { Confirm } from "../overlay/Confirm";
import type { IncomingFile } from "./IncomingFile";

/** What may come in at once, and what the person is asked first. */
export class ImportLimits {
    static readonly MB = 1024 * 1024;
    static readonly ASK_SIZE = 50 * ImportLimits.MB;
    static readonly LARGEST = 200 * ImportLimits.MB;
    static readonly ASK_COUNT = 200;

    constructor(private readonly confirm: Confirm) {}

    /** The files to add, and how many are too large to add at all. */
    async choose(files: IncomingFile[]): Promise<{ taken: IncomingFile[]; tooLarge: number }> {
        if (files.length > ImportLimits.ASK_COUNT) {
            const yes = await this.confirm.ask({
                title: `Add ${files.length} files?`,
                body: "This can take some time.",
                action: "Add",
            });
            if (!yes) return { taken: [], tooLarge: 0 };
        }
        const taken: IncomingFile[] = [];
        let tooLarge = 0;
        for (const one of files) {
            const size = one.file?.size ?? 0;
            if (size > ImportLimits.LARGEST) tooLarge += 1;
            else if (size <= ImportLimits.ASK_SIZE || (await this.wanted(one.file))) {
                taken.push(one);
            }
        }
        return { taken, tooLarge };
    }

    private wanted(file: File | null): Promise<boolean> {
        const size = Math.ceil((file?.size ?? 0) / ImportLimits.MB);
        return this.confirm.ask({
            title: "Add a large file?",
            body:
                `${file?.name} is ${size} MB. Large files make sync slow, ` +
                "and many git servers refuse files over 100 MB.",
            action: "Add",
            cancel: "Leave it out",
        });
    }
}
