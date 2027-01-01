import type { PageFault, PageFrame } from "../../bindings";
import type { Api } from "../services/Api";

/**
 * Hands the errors that nothing caught in the page to Rust, for the crash reports. Only the name
 * of an error and the places in its stack are taken, never its words.
 */
export class PageFaults {
    // A page hands over no more than this, so that a fault in a loop costs nothing.
    private static readonly MOST = 10;
    private static readonly LINES = 100;
    // A call with no name can still start with "async".
    private static readonly CHROMIUM = /^\s+at (?:(.*?) \(|async )?([^\s()]+):(\d+):(\d+)\)?$/;
    private static readonly WEBKIT = /^([^@]*)@(\S+):(\d+):(\d+)$/;

    private readonly handed = new Set<string>();

    constructor(
        private readonly api: Pick<Api, "reportPageFault">,
        // Where the scripts of the app come from. A place elsewhere is none of ours.
        private readonly root: string = `${location.protocol}//${location.host}/`,
    ) {}

    /** Takes the errors of a window. The answer ends that. */
    listen(target: EventTarget): () => void {
        const failed = (event: Event) => this.take((event as ErrorEvent).error);
        const rejected = (event: Event) => this.take((event as PromiseRejectionEvent).reason);
        target.addEventListener("error", failed);
        target.addEventListener("unhandledrejection", rejected);
        return () => {
            target.removeEventListener("error", failed);
            target.removeEventListener("unhandledrejection", rejected);
        };
    }

    // A fault in here would be a new error of the page, so nothing leaves this method. It is not
    // logged for the same reason.
    private take(error: unknown): void {
        try {
            if (this.handed.size >= PageFaults.MOST) return;
            const fault = this.read(error);
            if (!fault) return;
            const key = JSON.stringify(fault);
            if (this.handed.has(key)) return;
            this.handed.add(key);
            this.api.reportPageFault(fault).catch(() => {});
        } catch {
            return;
        }
    }

    private read(error: unknown): PageFault | null {
        const { name, message, stack } = (error ?? {}) as Partial<Error>;
        if (typeof name !== "string" || typeof stack !== "string") return null;
        const lines = this.calls(stack, String(message ?? "")).slice(0, PageFaults.LINES);
        // Chromium starts each call with "at". Any other line there is not a call.
        const chromium = lines.some((line) => PageFaults.CHROMIUM.test(line));
        const form = chromium ? PageFaults.CHROMIUM : PageFaults.WEBKIT;
        const frames = lines.flatMap((line) => this.frame(form.exec(line)));
        return frames.length > 0 ? { kind: name, frames } : null;
    }

    // Chromium repeats the words at the head of the stack, where they can look like calls.
    private calls(stack: string, message: string): string[] {
        const at = message ? stack.indexOf(message) : -1;
        const head = at >= 0 && !/[\n@]/.test(stack.slice(0, at));
        return stack.slice(head ? at + message.length : 0).split("\n");
    }

    private frame(found: RegExpExecArray | null): PageFrame[] {
        if (!found || !found[2].startsWith(this.root)) return [];
        const [, name, file, line, column] = found;
        return [{ file, line: Number(line), column: Number(column), function: name || null }];
    }
}
