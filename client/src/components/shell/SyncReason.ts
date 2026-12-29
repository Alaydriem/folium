import type { SyncState } from "../../js/bindings/SyncState";
import type { SyncTrouble } from "../../js/bindings/SyncTrouble";
import { RelativeAge } from "../look/parts/RelativeAge";
import { UnsentText } from "../look/parts/UnsentText";
import type { SyncLineState } from "../look/rows/SyncLineState";

type Waiting = Extract<SyncState, { kind: "NeedsYou" }>;

// Worst first.
enum Rank {
    Delete,
    Versions,
    Token,
    Name,
    Failed,
    Offline,
}

interface Problem {
    rank: Rank;
    // What follows the name of the notebook. The name of git is asked for without one.
    words: string;
}

export interface Reason {
    text: string;
    // The notebook with the worst problem. Null without a problem.
    repoId: string | null;
    sign: boolean;
    line: SyncLineState;
    // All sync is off and nothing is asked, so the line leads to the switch.
    toSwitch?: boolean;
    // Every notebook is only on this device, so the line offers the setup.
    local?: boolean;
}

// The words of the sync line: why the notebooks do not sync, or how old the last sync is.
export class SyncReason {
    private static readonly NAME = "Add your name to sync";
    private static readonly PAUSED = "Sync is off on this device";
    static readonly LOCAL = "Only on this device";

    static of(
        repos: { id: string; name: string }[],
        states: Record<string, SyncState>,
        troubles: Record<string, SyncTrouble>,
        now = Date.now(),
        paused = false,
    ): Reason {
        const found = repos.flatMap((repo) =>
            SyncReason.problems(states[repo.id], troubles[repo.id]).map((problem) => ({
                ...problem,
                repo,
            })),
        );
        // With all sync off, only what is asked of the person still counts. One name and email
        // address serve all notebooks.
        const all = found
            .filter((one) => !paused || one.rank <= Rank.Versions || one.rank === Rank.Name)
            .filter(
                (one, at) =>
                    one.rank !== Rank.Name ||
                    found.findIndex((other) => other.rank === Rank.Name) === at,
            )
            .sort((a, b) => a.rank - b.rank);
        if (all.length === 0) {
            if (paused) {
                const off = { repoId: null, sign: false, line: "off" as const };
                return { text: SyncReason.PAUSED, toSwitch: true, ...off };
            }
            const rest = SyncReason.rest(
                repos.map((repo) => states[repo.id]),
                now,
            );
            const local =
                repos.length > 0 &&
                repos.every((repo) => {
                    const state = states[repo.id];
                    return state?.kind === "Idle" && state.local;
                });
            return { ...rest, repoId: null, sign: false, local };
        }
        const [worst, ...others] = all;
        const words =
            worst.rank === Rank.Name ? SyncReason.NAME : `${worst.repo.name}: ${worst.words}`;
        return {
            text: others.length ? `${words} and ${others.length} more` : words,
            repoId: worst.repo.id,
            sign: true,
            line: worst.rank === Rank.Offline ? "offline" : "question",
        };
    }

    // What a sync asks, with no name of a notebook.
    static question(state: Waiting): string {
        const [first] = SyncReason.asked(state);
        if (!first) return "Waiting for your answer";
        return first.words[0].toUpperCase() + first.words.slice(1);
    }

    private static asked(state: Waiting): Problem[] {
        const found: Problem[] = [];
        const files = state.deletions?.count;
        if (files !== undefined) {
            const words = `delete ${files.toLocaleString("en-US")} ${files === 1 ? "file" : "files"}?`;
            found.push({ rank: Rank.Delete, words });
        }
        const notes = state.conflicts.length;
        if (notes > 0) {
            const words = notes === 1 ? "2 versions of a note" : `${notes} notes in 2 versions`;
            found.push({ rank: Rank.Versions, words });
        }
        if (state.author_missing) found.push({ rank: Rank.Name, words: SyncReason.NAME });
        return found;
    }

    private static told(state: SyncState | undefined): Problem[] {
        switch (state?.kind) {
            case "NeedsYou":
                return SyncReason.asked(state);
            case "Failed":
                return state.needs_token
                    ? [{ rank: Rank.Token, words: "token needed" }]
                    : [{ rank: Rank.Failed, words: "sync failed" }];
            case "Paused":
                return [{ rank: Rank.Failed, words: "sync is paused" }];
            case "Offline": {
                const unsent = state.unsent ? `, ${UnsentText.of(state.unsent)}` : "";
                return [{ rank: Rank.Offline, words: `offline${unsent}` }];
            }
            default:
                return [];
        }
    }

    private static kept({ kind }: SyncTrouble): Problem {
        switch (kind) {
            case "Deletions":
                return { rank: Rank.Delete, words: "files to delete" };
            case "Token":
                return { rank: Rank.Token, words: "token needed" };
            case "Author":
                return { rank: Rank.Name, words: SyncReason.NAME };
            case "Paused":
                return { rank: Rank.Failed, words: "sync is paused" };
            case "Old":
                return { rank: Rank.Failed, words: "changes wait to be sent" };
            default:
                return { rank: Rank.Failed, words: "sync failed" };
        }
    }

    // A trouble lasts over a restart, so it speaks when the state has nothing to say, or
    // something less bad such as a failure over an open question. A run that is under way may
    // end the trouble, so it is not told then.
    private static problems(state?: SyncState, trouble?: SyncTrouble): Problem[] {
        const told = SyncReason.told(state);
        if (!trouble || state?.kind === "Running") return told;
        const kept = SyncReason.kept(trouble);
        if (told.length === 0) return [kept];
        const worse = trouble.kind !== "Old" && told.every((one) => kept.rank < one.rank);
        return worse ? [kept, ...told.filter((one) => one.rank <= Rank.Name)] : told;
    }

    private static rest(
        states: (SyncState | undefined)[],
        now: number,
    ): { text: string; line: SyncLineState } {
        if (states.some((state) => state?.kind === "Running")) {
            return { text: "Syncing", line: "busy" };
        }
        const idle = states.flatMap((state) => (state?.kind === "Idle" ? [state] : []));
        // A notebook with no address has nothing to send, so it has no time.
        const synced = idle.filter((state) => !state.local).map((state) => state.at_ms);
        if (synced.length === 0) {
            if (idle.length > 0) return { text: SyncReason.LOCAL, line: "off" };
            return { text: "Sync is off", line: "off" };
        }
        const times = synced.filter((at) => at !== null);
        if (times.length < synced.length) return { text: "Not synced yet", line: "done" };
        const off = states.filter((state) => state?.kind === "Off").length;
        if (off > 0) {
            const notebooks = off === 1 ? "1 notebook is" : `${off} notebooks are`;
            return { text: `Synced, ${notebooks} off`, line: "done" };
        }
        return { text: `All synced ${RelativeAge.ago(Math.min(...times), now)}`, line: "done" };
    }
}
