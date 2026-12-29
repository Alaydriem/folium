/** A text that is nowhere on disk, as it waits in the store for an answer. */
export interface LostTextEntry {
    id: string;
    repoId: string;
    title: string;
    text: string;
}
