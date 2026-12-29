<script lang="ts">
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import { onDestroy, untrack } from "svelte";
    import { SvelteMap } from "svelte/reactivity";
    import PillButton from "../look/parts/PillButton.svelte";
    import type { ShellServices } from "./ShellServices";

    // Says where ideas are that the Inbox does not list.
    interface Props {
        services: ShellServices;
    }
    let { services }: Props = $props();

    const { repos } = untrack(() => services.repos);
    const { shown } = untrack(() => services.shown);

    const hidden = $derived(
        $repos.filter((repo) => !repo.missing && !$shown.some((one) => one.id === repo.id)),
    );

    // The ideas of each hidden notebook, by its id.
    const counts = new SvelteMap<string, number>();

    async function read(id: string, folder: string): Promise<void> {
        try {
            counts.set(id, await services.api.countNotes(id, folder));
        } catch (error) {
            await warn("the ideas were not counted", { repo_id: id, error: String(error) });
        }
    }

    $effect(() => {
        const wanted = hidden;
        untrack(() => {
            for (const repo of wanted) void read(repo.id, repo.settings.inbox_folder);
        });
    });

    let gone = false;
    let stop: (() => void) | undefined;
    void untrack(() => services.events)
        .onRepoChanged(({ repo_id }) => {
            const repo = hidden.find((one) => one.id === repo_id);
            if (repo) void read(repo.id, repo.settings.inbox_folder);
        })
        .then((unlisten) => (gone ? unlisten() : (stop = unlisten)));
    onDestroy(() => {
        gone = true;
        stop?.();
    });

    const found = $derived(
        hidden.flatMap((repo) => {
            const count = counts.get(repo.id);
            return count ? [{ repo, count }] : [];
        }),
    );
    const words = $derived.by(() => {
        const count = found.reduce((sum, one) => sum + one.count, 0);
        const ideas = count === 1 ? "1 idea is" : `${count} ideas are`;
        return found.length === 1
            ? `${ideas} in ${found[0].repo.name}, which is hidden.`
            : `${ideas} in ${found.length} hidden notebooks.`;
    });

    async function show(): Promise<void> {
        for (const { repo } of found) {
            await services.shown.toggle(repo.id);
            // The Inbox lists from the files of the notebook.
            void services.tree.load(repo.id);
        }
    }
</script>

{#if found.length > 0}
    <div class="hidden-ideas">
        <p>{words}</p>
        <PillButton kind="quiet" label="Show" onclick={show} />
    </div>
{/if}

<style>
    .hidden-ideas {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-8);
        padding: 0 var(--size-9);
    }

    p {
        margin: 0;
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    @media (pointer: coarse) {
        .hidden-ideas :global(button) {
            min-height: var(--size-touch);
        }
    }
</style>
