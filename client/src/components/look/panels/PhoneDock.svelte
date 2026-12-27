<script lang="ts">
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";
    import NavItem from "../rows/NavItem.svelte";
    import type { SidePanelView } from "./SidePanelView";
    import { SidePanelViews } from "./SidePanelViews";

    interface Props {
        // The view that shows, or none of the four.
        view?: SidePanelView | "none";
        onview?: (view: SidePanelView) => void;
        // The main button, which writes a new idea.
        onidea?: () => void;
    }
    let { view = "files", onview, onidea }: Props = $props();
</script>

<nav class="dock" aria-label="Folium">
    <div class="views">
        {#each SidePanelViews.all as entry (entry.id)}
            <NavItem
                layout="dock"
                label={entry.label}
                selected={entry.id === view}
                onclick={() => onview?.(entry.id)}
            >
                {#snippet icon()}<Glyph name={entry.glyph} color="currentColor" />{/snippet}
            </NavItem>
        {/each}
    </div>
    <span class="action">
        <RoundButton kind="main" aria-label="Idea" onclick={onidea}>
            {#snippet icon()}<Glyph name="plus" color="currentColor" />{/snippet}
        </RoundButton>
    </span>
</nav>

<style>
    .dock {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: space-between;
        gap: var(--size-8);
        width: 100%;
    }

    .views {
        display: flex;
        min-width: 0;
        padding: var(--size-5);
        border-radius: var(--radius-dock);
        background: var(--color-lift);
        box-shadow: var(--shadow-dock);
    }

    /* The items share the room that a narrow phone leaves. */
    .views :global(.dock) {
        flex: 0 1 var(--size-66);
        min-width: var(--size-touch);
    }

    .views :global(.item:hover) {
        background: var(--color-hair);
    }

    .views :global(.item.selected:hover) {
        background: var(--color-accent-wash);
    }

    .action {
        --round-size: var(--size-62);
        --glyph-size: var(--size-26);
        display: flex;
        flex: none;
    }

    .action :global(svg) {
        width: var(--size-26);
        height: var(--size-26);
    }
</style>
