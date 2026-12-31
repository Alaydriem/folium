import type { TreeEntry } from "../../bindings";

/** What a person reads after a move, or when nothing was moved. A folder of `null` is the top. */
export class MovedText {
    static readonly GONE = "This folder is not there any more. Nothing was moved.";

    static readonly NOT_MADE = "This folder could not be made. Nothing was moved.";

    // `notes` is the number of notes whose links Folium updated, without the ones that moved.
    // Several files are counted, one is not.
    static moved(
        folder: string | null,
        notes: number,
        several?: number,
        word: string = "artifact",
    ): string {
        const what = several === undefined ? "Moved" : `Moved ${MovedText.count(several, word)}`;
        const first = `${what} to ${MovedText.place(folder)}.`;
        if (notes === 0) return first;
        const them = several === undefined || several === 1 ? "it" : "them";
        return notes === 1
            ? `${first} 1 note links to ${them}, and its links are updated.`
            : `${first} ${notes} notes link to ${them}, and their links are updated.`;
    }

    static count(count: number, word: string = "artifact"): string {
        return `${count} ${word}${count === 1 ? "" : "s"}`;
    }

    // `there` is what holds the name already.
    static inUse(folder: string | null, there: TreeEntry["kind"]): string {
        const place = folder === null ? "The top of the notebook" : MovedText.place(folder);
        const noun = there === "Folder" ? "folder" : "file";
        return `${place} has a ${noun} with this name already. Nothing was moved.`;
    }

    private static place(folder: string | null): string {
        return folder === null
            ? "the top of the notebook"
            : folder.slice(folder.lastIndexOf("/") + 1);
    }
}
