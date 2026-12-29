import type { WindowPort } from "../../components/shell/WindowPort";

/** `WindowPort` with no window: a test asks to close and reads what happened. */
export class FakeWindow implements WindowPort {
    calls: string[] = [];
    private handler: (() => Promise<void>) | null = null;

    // Whether the page takes the close request.
    get listens(): boolean {
        return this.handler !== null;
    }

    async minimize(): Promise<void> {
        this.calls.push("minimize");
    }

    async toggleMaximize(): Promise<void> {
        this.calls.push("maximize");
    }

    async startDragging(): Promise<void> {
        this.calls.push("drag");
    }

    async close(): Promise<void> {
        this.calls.push("close");
        await this.handler?.();
    }

    async destroy(): Promise<void> {
        this.calls.push("destroy");
    }

    async restart(): Promise<void> {
        this.calls.push("restart");
    }

    async onCloseRequested(handler: () => Promise<void>): Promise<() => void> {
        this.handler = handler;
        return () => (this.handler = null);
    }
}
