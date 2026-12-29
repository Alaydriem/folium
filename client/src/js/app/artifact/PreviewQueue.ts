/**
 * Asks for the library pictures of one repo: one at a time, only for what was asked, not while
 * the app is in the background, and not after the library closes.
 */
export class PreviewQueue {
    private readonly waiting = new Set<string>();
    private taking: string | null = null;
    private closed = false;
    private readonly listener = () => void this.next();

    constructor(
        private readonly take: (path: string) => Promise<string | null>,
        // False when the picture is out of date by now, so that it is taken again.
        private readonly taken: (path: string, address: string) => unknown,
    ) {
        document.addEventListener("visibilitychange", this.listener);
    }

    ask(path: string): void {
        if (this.closed || this.taking === path) return;
        this.waiting.add(path);
        void this.next();
    }

    // Takes back what was asked and is not being taken yet.
    drop(path: string): void {
        this.waiting.delete(path);
    }

    close(): void {
        this.closed = true;
        this.waiting.clear();
        document.removeEventListener("visibilitychange", this.listener);
    }

    private async next(): Promise<void> {
        if (this.closed || this.taking !== null || document.visibilityState === "hidden") return;
        const [path] = this.waiting;
        if (path === undefined) return;
        this.waiting.delete(path);
        this.taking = path;
        try {
            const address = await this.take(path);
            if (!this.closed && address && this.taken(path, address) === false) {
                this.waiting.add(path);
            }
        } catch {
            // The library then shows the name and the icon.
        }
        this.taking = null;
        void this.next();
    }
}
