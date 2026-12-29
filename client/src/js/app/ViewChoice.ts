import { derived, get, writable, type Readable, type Writable } from "svelte/store";
import type { Repo } from "../bindings";

/** The notebooks of one view: all that are shown, or those that were ticked for this view. */
export class ViewChoice {
    // With more chosen than this the label counts them.
    private static readonly NAMED = 2;

    // Null without a choice of its own.
    private readonly pickedStore: Writable<string[] | null> = writable(null);
    public readonly chosen: Readable<Repo[]>;
    public readonly all: Readable<boolean>;
    public readonly label: Readable<string>;

    constructor(public readonly shown: Readable<Repo[]>) {
        const state = derived([shown, this.pickedStore], ([$shown, $picked]) => {
            const chosen = $shown.filter((repo) => $picked?.includes(repo.id) ?? true);
            const all = $picked === null || chosen.length === 0;
            // A notebook that was hidden leaves the choice for good.
            if ($picked && (all || chosen.length < $picked.length)) {
                this.pickedStore.set(all ? null : chosen.map((repo) => repo.id));
            }
            return { chosen: all ? $shown : chosen, all, total: $shown.length };
        });
        this.chosen = derived(state, ($state) => $state.chosen);
        this.all = derived(state, ($state) => $state.all);
        this.label = derived(state, ($state) => {
            if ($state.all) return "All shown";
            if ($state.chosen.length > ViewChoice.NAMED) {
                return `${$state.chosen.length} of ${$state.total} notebooks`;
            }
            return $state.chosen.map((repo) => repo.name).join(", ");
        });
    }

    toggle(id: string): void {
        const shown = get(this.shown).map((repo) => repo.id);
        if (!shown.includes(id)) return;
        const ticked = get(this.chosen).map((repo) => repo.id);
        const next = ticked.includes(id) ? ticked.filter((entry) => entry !== id) : [...ticked, id];
        // With none ticked, or all of them, the view has no choice of its own.
        this.pickedStore.set(next.length === 0 || next.length === shown.length ? null : next);
    }

    // This notebook alone.
    only(id: string): void {
        this.pickedStore.set([id]);
    }

    reset(): void {
        this.pickedStore.set(null);
    }
}
