/** The sentence of another note that links here, in three parts. */
export interface NoteBacklink {
    path: string;
    title: string;
    before: string;
    link: string;
    after: string;
}
