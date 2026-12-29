/** A path together with the id of its notebook: two notebooks can hold the same path. */
export class AtlasKey {
    static of(id: string, path: string): string {
        return `${id}\n${path}`;
    }

    static split(key: string): { id: string; path: string } {
        const at = key.indexOf("\n");
        return { id: key.slice(0, at), path: key.slice(at + 1) };
    }
}
