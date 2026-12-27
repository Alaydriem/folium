import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { Api } from "../services/Api";
import type { StorageTicket } from "./StorageTicket";

/**
 * Takes the storage writes of one artifact frame and saves them. The page is hostile: a message
 * counts only when it comes from the window of the frame, carries the token that only the frame
 * script of this page has, names the path of this page and has the right shape. A forged window
 * name can give the token to another page, but not the path. The page can write and never read
 * through here.
 */
export class StorageBridge {
    /** The bytes of all keys and values of one artifact, as Rust and the frame script count. */
    static readonly LIMIT = 1024 * 1024;

    /** The frame script looks for it at the start of the window name. */
    private static readonly MARK = "folium-storage:";

    private readonly encoder = new TextEncoder();
    private readonly values: Map<string, string>;
    private size = 0;

    // What is not saved yet. A clear comes before every change in the map.
    private clearing = false;
    private readonly waiting = new Map<string, string | null>();
    private saving = false;
    // The bytes of the names and values in `waiting`.
    private pending = 0;
    private readonly page: string;

    private closed = false;
    private readonly listener = (event: MessageEvent) => this.receive(event);

    /** `page` is the address that the frame loads. Another page of the frame gets nothing. */
    static ticket(page: string, data: Record<string, string>): StorageTicket {
        const token = Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) =>
            part.toString(16),
        ).join("-");
        const entries = Object.entries(data);
        const name = StorageBridge.MARK + JSON.stringify({ token, page, data: entries });
        return { token, page, name, data };
    }

    constructor(
        private readonly frame: HTMLIFrameElement,
        private readonly api: Api,
        private readonly repoId: string,
        private readonly path: string,
        private readonly ticket: StorageTicket,
    ) {
        this.page = new URL(ticket.page).pathname;
        this.values = new Map(Object.entries(ticket.data));
        for (const [name, value] of this.values) this.size += this.bytes(name, value);
        window.addEventListener("message", this.listener);
    }

    /** No message counts from here on. What came before is still saved. */
    close(): void {
        this.closed = true;
        window.removeEventListener("message", this.listener);
    }

    private receive(event: MessageEvent): void {
        const source = this.frame.contentWindow;
        // The origin of every sandboxed frame is "null", so only the window tells them apart.
        if (this.closed || !source || event.source !== source) return;
        const message = event.data as Record<string, unknown> | null;
        if (message?.folium !== "storage" || message.token !== this.ticket.token) return;
        if (message.page !== this.page) return;

        const { op, name, value } = message;
        if (op === "clear") {
            this.values.clear();
            this.size = 0;
            this.waiting.clear();
            this.pending = 0;
            this.clearing = true;
        } else if (op === "set" && typeof name === "string" && typeof value === "string") {
            if (!this.set(name, value)) return;
        } else if (op === "remove" && typeof name === "string") {
            const old = this.values.get(name);
            if (old === undefined) return;
            this.size -= this.bytes(name, old);
            this.values.delete(name);
            this.wait(name, null);
        } else {
            return;
        }
        void this.save();
    }

    private set(name: string, value: string): boolean {
        // Longer than the limit in any encoding, so it is not even measured.
        const tooLong = name.length + value.length > StorageBridge.LIMIT;
        const old = this.values.get(name);
        const next = tooLong
            ? Infinity
            : this.size - (old === undefined ? 0 : this.bytes(name, old)) + this.bytes(name, value);
        // A page that writes and removes new names faster than they are saved fills the queue.
        const queued = tooLong ? 0 : this.pending + this.bytes(name, value);
        if (next > StorageBridge.LIMIT || queued > 2 * StorageBridge.LIMIT) {
            this.refuse("QuotaExceededError", tooLong ? name.slice(0, 100) : name);
            return false;
        }
        this.size = next;
        this.values.set(name, value);
        this.wait(name, value);
        return true;
    }

    private wait(name: string, value: string | null): void {
        this.unwait(name);
        this.waiting.set(name, value);
        this.pending += this.bytes(name, value ?? "");
    }

    private unwait(name: string): void {
        const value = this.waiting.get(name);
        if (value === undefined) return;
        this.waiting.delete(name);
        this.pending -= this.bytes(name, value ?? "");
    }

    private bytes(name: string, value: string): number {
        return this.encoder.encode(name).length + this.encoder.encode(value).length;
    }

    private refuse(error: string, name: string): void {
        this.frame.contentWindow?.postMessage({ folium: "storage", error, name }, "*");
    }

    // One call at a time, so the writes of a key arrive in order, and a fast page makes one call
    // for many writes.
    private async save(): Promise<void> {
        if (this.saving) return;
        this.saving = true;
        // A page that writes several keys in one go is read first.
        await Promise.resolve();
        while (this.clearing || this.waiting.size > 0) {
            const next = this.waiting.entries().next().value;
            try {
                if (this.clearing) {
                    this.clearing = false;
                    await this.api.artifactStorageClear(this.repoId, this.path);
                } else if (next) {
                    this.unwait(next[0]);
                    await this.api.artifactStorageSet(this.repoId, this.path, next[0], next[1]);
                }
            } catch (error) {
                await warn("the storage of an artifact was not saved", {
                    repo_id: this.repoId,
                    error: String(error),
                });
                this.refuse("NotSaved", next?.[0] ?? "");
            }
        }
        this.saving = false;
    }
}
