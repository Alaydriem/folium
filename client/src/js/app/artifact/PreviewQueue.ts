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
        private readonly taken: (path: string, address: string) => void,
    ) {
        document.addEventListener("visibilitychange", this.listener);
    }

    ask(path: string): void {
        if (this.closed || this.taking === path) return;
        this.waiting.add(path);
        void this.next();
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
            if (!this.closed && address) this.taken(path, address);
        } catch {
            // The library then shows the name and the icon.
        }
        this.taking = null;
        void this.next();
    }
}
