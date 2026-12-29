import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { Api } from "../../js/app/services/Api";

/**
 * The text of one idea. It becomes a file with its first letter, and each later save goes into
 * that file. An idea with no text leaves no file.
 */
export class PhoneIdeaDraft {
    static readonly DELAY = 1000;

    path: string | null = null;

    private version = "";
    private text = "";
    private saved = "";
    // Nothing more is written once the page gave the text up.
    private stopped = false;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private chain: Promise<void> = Promise.resolve();

    constructor(
        private readonly api: Api,
        private readonly repoId: string,
        private readonly report: (saved: boolean, why: string) => void = () => {},
    ) {}

    get empty(): boolean {
        return this.text.trim() === "";
    }

    write(text: string): void {
        this.text = text;
        this.stop();
        this.timer = setTimeout(() => void this.flush().catch(() => {}), PhoneIdeaDraft.DELAY);
    }

    flush(): Promise<void> {
        this.stop();
        return this.queue(() => this.save());
    }

    // Saves, and takes away a file whose text was all removed.
    async close(): Promise<void> {
        await this.flush();
        await this.queue(async () => {
            if (!this.path || !this.empty) return;
            await this.api.deleteEntry(this.repoId, this.path);
            this.path = null;
        });
    }

    abandon(): void {
        this.stopped = true;
        this.stop();
    }

    // For an idea that goes to another repo: a file that was made for it goes too.
    discard(): Promise<void> {
        this.abandon();
        return this.queue(async () => {
            if (!this.path) return;
            await this.api.deleteEntry(this.repoId, this.path);
            this.path = null;
        });
    }

    private async save(): Promise<void> {
        if (this.stopped) return;
        const text = this.text;
        if (text === this.saved || (!this.path && text.trim() === "")) return;
        try {
            if (this.path) {
                const outcome = await this.api.saveDocument(this.repoId, {
                    path: this.path,
                    base_version: this.version,
                    edits: [{ from: 0, to: this.saved.length, insert: text }],
                });
                // The file changed elsewhere: it stays, and this text goes into a new one.
                if (outcome.kind === "Saved") this.version = outcome.version;
                else await this.create(text);
            } else {
                await this.create(text);
            }
            this.saved = text;
            if (!this.stopped) this.report(true, "");
        } catch (error) {
            if (!this.stopped) this.report(false, String(error).replace(/^Error: /, ""));
            await warn("an idea was not saved", { repo_id: this.repoId });
            throw error;
        }
    }

    private async create(text: string): Promise<void> {
        const document = await this.api.createIdea(this.repoId, text);
        this.path = document.path;
        this.version = document.version;
    }

    private stop(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
    }

    private queue(work: () => Promise<void>): Promise<void> {
        const next = this.chain.then(work);
        this.chain = next.catch(() => {});
        return next;
    }
}
