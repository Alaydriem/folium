import { get, type Readable } from "svelte/store";
import { UnreadEntry } from "../../../components/shell/UnreadEntry";
import type { LinkAnswer, LinkPlace } from "../../bindings";
import type { OutsideActions } from "../files/OutsideActions";
import type { LinkArrival } from "../links/LinkArrival";
import type { TabManager } from "../TabManager";
import type { EditorHost } from "./EditorHost";
import type { ShellHost } from "./ShellHost";

/** The window as the editor of a file in no notebook sees it. Such a file has no other tabs. */
export class OutsideHost implements EditorHost {
    private static readonly NOTE = /\.(md|markdown)$/i;

    constructor(
        private readonly shell: ShellHost,
        private readonly repoId: string,
        private readonly tabs: TabManager,
        private readonly arrivals: Readable<Pick<LinkArrival, "follow"> | null>,
        private readonly others: Pick<OutsideActions, "openWith">,
    ) {}

    openNote(path: string, options: { newTab: boolean; heading?: string; beside?: boolean }): void {
        this.shell.openNote(path, options);
    }

    // Any other file goes to a program that the person picks, and a page only after its warning.
    openFile(path: string, newTab: boolean, beside = false): void {
        if (OutsideHost.NOTE.test(path)) this.openNote(path, { newTab, beside });
        else void this.others.openWith(this.repoId, UnreadEntry.of(path));
    }

    standsBeside(path: string): boolean {
        return OutsideHost.NOTE.test(path);
    }

    openWeb(address: string): void {
        this.shell.openWeb(address);
    }

    openPlaces(name: string, places: LinkPlace[], newTab: boolean): void {
        const [place] = places;
        const one = places.length === 1;
        if (one && place.kind === "Note") {
            const target = { kind: "note" as const, repoId: place.repo_id, path: place.path };
            void this.tabs.open(target, { newTab });
            return;
        }
        // An empty notebook name makes the question one about notes.
        const answer: LinkAnswer = one
            ? { kind: "Found", place }
            : { kind: "Several", notebook: "", name, places };
        void get(this.arrivals)?.follow(Promise.resolve(answer));
    }
}
