<script lang="ts">
    import type { Snippet } from "svelte";
    import SectionLabel from "../rows/SectionLabel.svelte";

    interface Props {
        label?: string;
        // The rows of the group.
        children?: Snippet;
    }
    let { label = "", children }: Props = $props();
</script>

<div class="row-group">
    {#if label}<span class="label"><SectionLabel text={label} /></span>{/if}
    <div class="rows" role="group" aria-label={label || undefined}>{@render children?.()}</div>
</div>

<style>
    .row-group {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-8);
        width: 100%;
    }

    .label {
        padding-left: var(--size-8);
    }

    .rows {
        display: flex;
        flex-direction: column;
        width: 100%;
        overflow: hidden;
        border-radius: var(--radius-group);
        background: var(--color-group);
    }

    /* A row fills the group, so its ring is drawn inside it. */
    .rows :global(:focus-visible) {
        outline-offset: calc(-1 * var(--focus-space));
    }
</style>
