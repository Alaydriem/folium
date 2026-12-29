/** A note that is to take the cursor when it opens, so that the person types at once. */
export class WriteRequests {
    static readonly shared = new WriteRequests();

    #asked: string | null = null;

    ask(repoId: string, path: string): void {
        this.#asked = `${repoId}\n${path}`;
    }

    /** True once, for the note that was asked for. */
    take(repoId: string, path: string): boolean {
        if (this.#asked !== `${repoId}\n${path}`) return false;
        this.#asked = null;
        return true;
    }
}
