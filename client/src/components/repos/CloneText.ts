import type { BranchMissing } from "../../js/bindings/BranchMissing";
import type { CloneJob } from "../../js/app/CloneJob";
import type { ClonePhase } from "../../js/bindings/ClonePhase";
import type { CloneStepWords } from "./CloneStepWords";

/** The words about a clone that runs. */
export class CloneText {
    private static readonly NUMBERS = new Intl.NumberFormat("en-US");

    static readonly STEPS: readonly CloneStepWords[] = [
        { phase: "Connecting", later: "Connect", now: "Connecting", done: "Connected" },
        { phase: "Receiving", later: "Receive", now: "Receiving", done: "Received" },
        { phase: "Unpacking", later: "Unpack", now: "Unpacking", done: "Unpacked" },
        {
            phase: "Writing",
            later: "Write the files",
            now: "Writing the files",
            done: "Files written",
        },
    ];

    /** The step that the clone is in. */
    static at(job: CloneJob): number {
        const phase: ClonePhase = job.progress?.phase ?? "Connecting";
        return this.STEPS.findIndex((step) => step.phase === phase);
    }

    /** The numbers under the bar. Empty while there are none. */
    static numbers(job: CloneJob): string {
        const progress = job.progress;
        if (!progress || progress.phase === "Connecting") return "";
        const of = this.count(progress.done, progress.total);
        if (progress.phase === "Unpacking") return of;
        if (progress.phase === "Writing") return `${of} files`;
        return `${of} objects${this.size(progress.bytes)}`;
    }

    /** One short line for the row of the list. */
    static row(job: CloneJob): string {
        if (job.failure) return "The clone failed";
        const progress = job.progress;
        const word = this.STEPS[this.at(job)].now;
        if (!progress || progress.phase === "Connecting") return word;
        const short = progress.phase === "Writing" ? "Writing" : word;
        return `${short}, ${this.count(progress.done, progress.total)}`;
    }

    /** Before Rust said the name, a plain word stands for it. */
    static name(job: CloneJob): string {
        return job.progress?.name ?? job.name ?? "New notebook";
    }

    /** The address without the login that a person may have typed into it. */
    static address(url: string): string {
        return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)?[^/?#]*@/i, "$1");
    }

    /** The address as a person reads it, with no scheme and no ".git". */
    static short(url: string): string {
        return this.address(url)
            .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
            .replace(/\.git\/?$/, "");
    }

    /** For a download that took another branch than the one of the backup. */
    static gone({ wanted, used }: BranchMissing): string {
        const gone = `The branch ${wanted} is not on the server any more.`;
        return used ? `${gone} Folium uses ${used}.` : gone;
    }

    private static count(done: number, total: number): string {
        return `${this.NUMBERS.format(done)} of ${this.NUMBERS.format(total)}`;
    }

    private static size(bytes: number): string {
        if (!bytes) return "";
        const mega = bytes / (1024 * 1024);
        if (mega >= 1) return `, ${this.NUMBERS.format(Math.round(mega))} MB`;
        return `, ${Math.max(1, Math.round(bytes / 1024))} KB`;
    }
}
