import type { IncomingFile } from "./IncomingFile";

/** Names for what the clipboard holds. Every picture without a file comes as `image.png`. */
export class PastedName {
    private static readonly NAMELESS = "image.png";

    static of(files: IncomingFile[], at: Date): IncomingFile[] {
        const [one] = files;
        if (files.length !== 1 || one.file?.name !== PastedName.NAMELESS) return files;
        const name = `Screenshot ${PastedName.stamp(at)}.png`;
        return [{ ...one, file: new File([one.file], name, { type: one.file.type }) }];
    }

    private static stamp(at: Date): string {
        const two = (value: number) => String(value).padStart(2, "0");
        const day = [at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())].join("-");
        return `${day} ${[at.getHours(), at.getMinutes(), at.getSeconds()].map(two).join(".")}`;
    }
}
