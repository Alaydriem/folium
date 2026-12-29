<script lang="ts">
    import type { Snippet } from "svelte";
    import type { Repo } from "../../js/bindings";
    import type { GraphAtlas } from "../../js/app/graph/GraphAtlas";
    import RepoSign from "../look/parts/RepoSign.svelte";
    import { RepoDye } from "../repos/RepoDye";

    interface Props {
        atlas: GraphAtlas;
        repos: Repo[];
        trail: Snippet;
    }
    let { atlas, repos, trail }: Props = $props();

    let closed = $derived(atlas.closed);
    let counts = $derived(atlas.counts);
    let height = $derived(Math.max(0, ...$closed.map((island) => island.y + island.r)));
    let byId = $derived(new Map(repos.map((repo) => [repo.id, repo])));
    let width = $state(0);

    // A width that is not measured yet still gives each notebook a place.
    $effect(() => atlas.resize(width || 960));
</script>

<div class="closed">
    <div class="bar">
        <span class="hint">Click a notebook to see its notes</span>
        <span class="trail">{@render trail()}</span>
    </div>
    <div class="scroller">
        <div class="field" bind:clientWidth={width} style:height="{height}px">
            {#each $closed as island (island.repo)}
                {const repo = $derived(byId.get(island.repo))}
                {#if repo}
                    {const count = $derived($counts[repo.id])}
                    <button
                        type="button"
                        class="island"
                        style:--dye={RepoDye.of(repo.settings)}
                        style:left="{island.x - island.r}px"
                        style:top="{island.y - island.r}px"
                        style:width="{2 * island.r}px"
                        style:height="{2 * island.r}px"
                        onclick={() => atlas.enter(repo.id)}
                    >
                        <span class="sign">
                            <RepoSign
                                color={RepoDye.of(repo.settings)}
                                icon={RepoDye.icon(repo.settings)}
                            />
                        </span>
                        <bdi class="name">{repo.name}</bdi>
                        <span class="count">
                            {count === undefined
                                ? ""
                                : `${count} ${count === 1 ? "note" : "notes"}`}
                        </span>
                    </button>
                {/if}
            {/each}
        </div>
    </div>
</div>

<style>
    .closed {
        display: flex;
        flex-direction: column;
        gap: var(--size-14);
        width: 100%;
        height: 100%;
        padding: var(--size-20);
        background: var(--color-surface);
    }

    .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-10);
        padding-left: var(--size-12);
    }

    .hint {
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .trail {
        display: flex;
        align-items: center;
        gap: var(--size-10);
        min-width: 0;
        margin-left: auto;
    }

    .scroller {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-height: 0;
        overflow: hidden auto;
    }

    .field {
        position: relative;
        flex: none;
        width: 100%;
        margin: auto 0;
    }

    .island {
        position: absolute;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--size-4);
        border: var(--size-1) solid transparent;
        border-radius: 50%;
        background: color-mix(in srgb, var(--color-ink) 4%, transparent);
    }

    .island:focus-visible {
        border-color: var(--dye);
    }

    @media (hover: hover) {
        .island:hover {
            border-color: var(--dye);
        }
    }

    .sign {
        --mark-size: var(--size-18);
        display: flex;
        align-items: center;
        justify-content: center;
        width: var(--size-34);
        height: var(--size-34);
        border-radius: var(--radius-row);
        background: color-mix(in srgb, var(--dye) 22%, transparent);
    }

    .name {
        max-width: 90%;
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .count {
        color: var(--color-soft);
        font-size: var(--type-12);
        line-height: var(--leading-20);
    }
</style>
