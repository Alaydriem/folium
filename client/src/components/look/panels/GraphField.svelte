<script lang="ts">
    import type { Snippet } from "svelte";

    interface Props {
        // The graph itself: the canvas in the app.
        children?: Snippet;
    }
    let { children }: Props = $props();
</script>

<div class="graph-field">{@render children?.()}</div>

<style>
    .graph-field {
        position: relative;
        display: flex;
        flex: 1;
        width: 100%;
        height: 100%;
        min-width: 0;
        min-height: 0;
        overflow: hidden;
    }
</style>
