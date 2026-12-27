<script lang="ts">
    import type { Crumb } from "../../js/app/graph/Crumb";
    import PillButton from "../look/parts/PillButton.svelte";

    interface Props {
        crumbs: Crumb[];
        // The name of the open island.
        open: string | null;
        onlevel: (folder: string) => void;
        onenter: () => void;
    }
    let { crumbs, open, onlevel, onenter }: Props = $props();
</script>

<nav class="path" aria-label="Folder of the map">
    {#each crumbs as { folder, name }, index (folder)}
        {#if index > 0}<span class="slash" aria-hidden="true">/</span>{/if}
        {#if index === crumbs.length - 1}
            <span class="here" aria-current="location">{name}</span>
        {:else}
            <button type="button" class="up" onclick={() => onlevel(folder)}>{name}</button>
        {/if}
    {/each}
    {#if open}
        <PillButton label="Go inside {open}" kind="quiet" onclick={onenter} />
    {/if}
</nav>

<style>
    .path {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-6);
        min-height: var(--size-34);
        padding-left: var(--size-14);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .slash {
        color: var(--color-quiet);
    }

    .here {
        margin-right: var(--size-10);
        color: var(--color-ink);
        font-weight: 700;
    }

    .up {
        border-radius: var(--radius-menu);
        color: var(--color-soft);
    }

    @media (hover: hover) {
        .up:hover {
            color: var(--color-ink);
        }
    }

    @media (pointer: coarse) {
        .up {
            min-width: var(--size-touch);
            min-height: var(--size-touch);
        }
    }
</style>
