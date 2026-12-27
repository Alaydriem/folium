/** A file that was added for a note, with the link that opens it. */
export interface AddedLink {
    path: string;
    // The whole link, with its brackets.
    insert: string;
    // Whether the link shows its file when it is alone on a line.
    embeds: boolean;
}
