<script lang="ts">
    import type { Snippet } from "svelte";

    interface Props {
        // The details, one MetaItem each.
        children?: Snippet;
    }
    let { children }: Props = $props();
</script>

<div class="meta-line">{@render children?.()}</div>

<style>
    .meta-line {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-6) var(--size-19);
        width: 100%;
    }
</style>
