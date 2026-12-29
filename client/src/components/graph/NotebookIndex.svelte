<script lang="ts">
    import type { Repo } from "../../js/bindings";
    import RepoSign from "../look/parts/RepoSign.svelte";
    import { RepoDye } from "../repos/RepoDye";

    interface Props {
        repos: Repo[];
        counts: Record<string, number>;
        onpick: (id: string) => void;
    }
    let { repos, counts, onpick }: Props = $props();
</script>

<nav class="index" aria-label="Open another">
    <span class="heading">Open another</span>
    {#each repos as repo (repo.id)}
        <button type="button" class="row" onclick={() => onpick(repo.id)}>
            <span class="sign" style:--dye={RepoDye.of(repo.settings)}>
                <RepoSign color={RepoDye.of(repo.settings)} icon={RepoDye.icon(repo.settings)} />
            </span>
            <bdi class="name">{repo.name}</bdi>
            <span class="count">{counts[repo.id] ?? ""}</span>
        </button>
    {/each}
</nav>

<style>
    .index {
        display: flex;
        flex-direction: column;
        align-self: flex-end;
        width: min(100%, var(--width-side));
        min-height: 0;
        margin: auto 0;
        overflow-y: auto;
    }

    .heading {
        padding: var(--size-6) var(--size-10);
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-20);
    }

    .row {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-10);
        height: var(--size-38);
        padding: 0 var(--size-10);
        border-radius: var(--radius-row);
        color: var(--color-ink);
        font-size: var(--type-13);
        font-weight: 700;
    }

    @media (hover: hover) {
        .row:hover {
            background: var(--color-hair);
        }
    }

    @media (pointer: coarse) {
        .row {
            min-height: var(--size-touch);
        }
    }

    .sign {
        --mark-size: var(--size-16);
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--size-24);
        height: var(--size-24);
        border-radius: var(--radius-row);
        background: color-mix(in srgb, var(--dye) 22%, transparent);
    }

    .name {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-align: left;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .count {
        color: var(--color-quiet);
        font-weight: 400;
    }

    /* A narrow window has no room beside the graph. */
    @container folium (max-width: 559.98px) {
        .index {
            display: none;
        }
    }
</style>
