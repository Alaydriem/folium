<script lang="ts">
    import type { Snippet } from "svelte";

    interface Props {
        // The search field.
        field?: Snippet;
        // The chips that narrow the search.
        scope?: Snippet;
        // The results, one SearchResult each.
        children?: Snippet;
    }
    let { field, scope, children }: Props = $props();
</script>

<div class="search-sheet">
    {@render field?.()}
    {#if scope}<div class="scope">{@render scope()}</div>{/if}
    <div class="results" role="listbox" aria-label="Results">{@render children?.()}</div>
</div>

<style>
    .search-sheet {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-12);
        width: var(--width-search);
        max-width: 100%;
        max-height: 100%;
        padding: var(--size-14);
        border-radius: var(--radius-search);
        background: var(--color-surface);
        box-shadow: var(--shadow-ask);
    }

    .scope {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        gap: var(--size-6);
        width: 100%;
    }

    .results {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-4);
        width: 100%;
        min-height: 0;
        overflow-y: auto;
    }

    /* The list scrolls, so a ring is drawn inside its row. */
    .results :global(:focus-visible) {
        outline-offset: calc(-1 * var(--focus-space));
    }

    @container folium (max-width: 559.98px) {
        .search-sheet {
            width: 100%;
            height: 100%;
            padding-inline: var(--inset-phone);
            border-radius: 0;
            box-shadow: none;
        }
    }
</style>
