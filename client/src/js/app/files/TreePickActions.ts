import { get } from "svelte/store";
import type { HeldSelection } from "../../../components/library/HeldSelection";
import { Selection } from "../../../components/library/Selection";
import type { ShellServices } from "../../../components/shell/ShellServices";
import type { TreeEntry } from "../../bindings";
import { FileActions } from "../FileActions";
import { MoveRequests } from "./MoveRequests";
import { TreePicks } from "./TreePicks";

/** What can be done with the picked rows of the file list, with one question and one Undo. */
export class TreePickActions {
    private readonly actions: FileActions;

    constructor(private readonly services: ShellServices) {
        this.actions = new FileActions(services);
    }

    // The picked entries, without those in a picked folder.
    entries(): TreeEntry[] {
        const { repoId, paths } = get(this.services.tree.picks.state);
        if (repoId === null) return [];
        const all = get(this.services.tree.trees)[repoId]?.entries ?? [];
        return Selection.outermost(all.filter((entry) => paths.has(entry.path)));
    }

    // Whether this row stands for all picked ones, of which there are several.
    isOneOf(repoId: string, path: string): boolean {
        const picked = get(this.services.tree.picks.state);
        return (
            picked.repoId === repoId &&
            TreePicks.has(picked.paths, path) &&
            this.entries().length > 1
        );
    }

    async delete(): Promise<void> {
        await this.run(async (repoId, entries) => {
            if (entries.length === 1) await this.actions.delete(repoId, entries[0]);
            else await this.actions.deleteAll(repoId, entries, this.held(repoId));
        });
    }

    // Asks for the folder in the window "Move to...".
    async move(): Promise<void> {
        await this.run(
            (repoId, entries) =>
                new Promise<void>((done) =>
                    MoveRequests.shared.ask({
                        repoId,
                        entries,
                        held: entries.length > 1 ? this.held(repoId) : undefined,
                        done: () => done(),
                    }),
                ),
        );
    }

    // For a dragged row: a picked one takes all picked ones along.
    async drop(repoId: string, from: string, folder: string | null): Promise<void> {
        if (!this.isOneOf(repoId, from)) {
            await this.actions.move(repoId, from, folder);
            return;
        }
        await this.run(async (_, entries) => {
            await this.actions.moveAll(repoId, entries, folder, this.held(repoId));
        });
    }

    private async run(
        action: (repoId: string, entries: TreeEntry[]) => Promise<void>,
    ): Promise<void> {
        const { picks } = this.services.tree;
        const { repoId } = get(picks.state);
        const entries = this.entries();
        if (picks.running || repoId === null || entries.length === 0) return;
        picks.running = true;
        try {
            await action(repoId, entries);
        } finally {
            picks.running = false;
        }
    }

    private held(repoId: string): HeldSelection {
        return {
            shown: () => get(this.services.tree.picks.state).repoId === repoId,
            paths: () => this.entries().map((entry) => entry.path),
            word: "item",
        };
    }
}
