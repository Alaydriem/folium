<script lang="ts">
    import type { Snippet } from "svelte";
    import Glyph from "../parts/Glyph.svelte";

    interface Props {
        label?: string;
        // A CSS color value made of a token.
        color?: string;
        icon?: Snippet;
    }
    let { label = "14 June", color = "var(--color-soft)", icon }: Props = $props();
</script>

<span class="meta" style:color>
    <span class="kind">
        {#if icon}{@render icon()}{:else}<Glyph name="calendar" color="currentColor" />{/if}
    </span>
    <span class="label">{label}</span>
</span>

<style>
    .meta {
        --glyph-size: var(--size-16);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-7);
    }

    .kind {
        display: flex;
    }

    .label {
        font-size: var(--type-13);
        line-height: var(--leading-20);
        white-space: nowrap;
    }
</style>
