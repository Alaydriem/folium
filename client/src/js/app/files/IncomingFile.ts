/** One file from outside the repo. */
export interface IncomingFile {
    // `null` when the system could not give the file.
    file: File | null;
    // The dropped folder that the file came in. Each dropped folder is an object of its own.
    root: { readonly name: string } | null;
    // The folders between `root` and the file.
    within: string[];
}
