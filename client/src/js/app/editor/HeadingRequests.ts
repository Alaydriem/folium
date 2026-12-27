/** The heading that a note must show when its screen opens or comes to the front. */
export class HeadingRequests {
    #wanted = new Map<string, string>();

    ask(repoId: string, path: string, heading: string): void {
        this.#wanted.set(`${repoId}\n${path}`, heading);
    }

    take(repoId: string, path: string): string | null {
        const key = `${repoId}\n${path}`;
        const heading = this.#wanted.get(key) ?? null;
        this.#wanted.delete(key);
        return heading;
    }
}
