import type { ArtifactItem } from "../../js/bindings";
import type { Api } from "../../js/app/services/Api";

/**
 * What the steps under a file hand on to the steps under the next one: the files that were read
 * last, and the button that had the focus.
 */
export class SetStepMemory {
    private static readonly lists = new WeakMap<Api, Map<string, ArtifactItem[]>>();
    private static readonly held = new WeakMap<Api, { path: string; button: string }>();

    static list(api: Api, repoId: string): ArtifactItem[] {
        return SetStepMemory.lists.get(api)?.get(repoId) ?? [];
    }

    static keep(api: Api, repoId: string, items: ArtifactItem[]): void {
        const lists = SetStepMemory.lists.get(api) ?? new Map<string, ArtifactItem[]>();
        SetStepMemory.lists.set(api, lists.set(repoId, items));
    }

    // `path` is the file that the step goes to.
    static hold(api: Api, path: string, button: string): void {
        SetStepMemory.held.set(api, { path, button });
    }

    // The button that had the focus on the way to this file, one time.
    static take(api: Api, path: string): string | null {
        const held = SetStepMemory.held.get(api);
        if (held?.path !== path) return null;
        SetStepMemory.held.delete(api);
        return held.button;
    }
}
