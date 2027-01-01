import type { Api } from "../services/Api";

/** Web images, loaded through Rust, at most 4 at a time. */
export class RemoteImages {
    static readonly MOST = 4;

    #running = 0;
    #waiting: (() => void)[] = [];
    #loaded = new Map<string, Promise<string>>();

    constructor(private readonly api: Api) {}

    /** The image as a `data:` URL. A failed address is asked again on the next call. */
    load(repoId: string, url: string): Promise<string> {
        let found = this.#loaded.get(url);
        if (!found) {
            found = this.#take(repoId, url);
            this.#loaded.set(url, found);
            found.catch(() => this.#loaded.delete(url));
        }
        return found;
    }

    async #take(repoId: string, url: string): Promise<string> {
        if (this.#running >= RemoteImages.MOST) {
            await new Promise<void>((resolve) => this.#waiting.push(resolve));
        } else {
            this.#running += 1;
        }
        try {
            return await this.api.loadRemoteImage(repoId, url);
        } finally {
            // The place goes to the next one in line, if there is one.
            const next = this.#waiting.shift();
            if (next) next();
            else this.#running -= 1;
        }
    }
}
