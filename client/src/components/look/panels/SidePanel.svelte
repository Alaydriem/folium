<script lang="ts">
    import type { Snippet } from "svelte";
    import Glyph from "../parts/Glyph.svelte";
    import NavItem from "../rows/NavItem.svelte";
    import type { SidePanelView } from "./SidePanelView";
    import { SidePanelViews } from "./SidePanelViews";

    interface Props {
        // The view that shows. Null selects none.
        view?: SidePanelView | null;
        // Without a repo there is nothing to show.
        disabled?: boolean;
        // False for a repo that has no Inbox folder.
        inbox?: boolean;
        onview?: (view: SidePanelView, event: MouseEvent) => void;
        // The repo and its search.
        head?: Snippet;
        // The list of the view.
        children?: Snippet;
        foot?: Snippet;
    }
    let {
        view = "files",
        disabled = false,
        inbox = true,
        onview,
        head,
        children,
        foot,
    }: Props = $props();
    let views = $derived(SidePanelViews.all.filter((entry) => inbox || entry.id !== "inbox"));
</script>

<nav class="side" aria-label="Sidebar">
    {#if head}<div class="head" data-tauri-drag-region>{@render head()}</div>{/if}
    <div class="views" role="group" aria-label="Show">
        {#each views as entry (entry.id)}
            <NavItem
                label={entry.label}
                selected={entry.id === view}
                aria-pressed={entry.id === view}
                {disabled}
                onclick={(event) => onview?.(entry.id, event)}
            >
                {#snippet icon()}<Glyph name={entry.glyph} color="currentColor" />{/snippet}
            </NavItem>
        {/each}
    </div>
    <div class="list">{@render children?.()}</div>
    {@render foot?.()}
</nav>

<style>
    .side {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-14);
        width: var(--width-side);
        height: 100%;
        min-height: 0;
        padding: var(--size-12) var(--size-12) calc(var(--size-12) + var(--inset-bottom))
            calc(var(--size-12) + var(--inset-left));
        background: var(--color-base);
    }

    .head {
        flex: none;
    }

    .views {
        display: flex;
        flex: none;
        flex-direction: column;
        width: 100%;
    }

    .list {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-8);
        width: 100%;
        min-height: 0;
        overflow: hidden;
    }

    /* The list cuts off what leaves it, so a ring is drawn inside its row. */
    .list :global(:focus-visible) {
        outline-offset: calc(-1 * var(--focus-space));
    }
</style>
