<script lang="ts">
    import type { Snippet } from "svelte";
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";
    import SectionLabel from "../rows/SectionLabel.svelte";

    interface Props {
        onexpand?: () => void;
        // The small graph.
        graph?: Snippet;
        // The sentences that link here, one Backlink each.
        children?: Snippet;
        // The headings of the page. Left out when it has none.
        outline?: Snippet;
    }
    let { onexpand, graph, children, outline }: Props = $props();
</script>

<section class="relations" aria-label="Relations">
    <div class="head">
        <SectionLabel text="Graph" />
        <RoundButton aria-label="Show in graph" onclick={onexpand}>
            {#snippet icon()}<Glyph name="expand" color="var(--color-quiet)" />{/snippet}
        </RoundButton>
    </div>
    {@render graph?.()}
    {#if children}
        <SectionLabel text="Linked from" />
        <div class="backlinks">{@render children()}</div>
    {/if}
    {#if outline}
        <SectionLabel text="On this page" />
        <div class="outline">{@render outline()}</div>
    {/if}
</section>

<style>
    .relations {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-14);
        width: var(--width-relations);
        max-width: 100%;
    }

    .head {
        --round-size: var(--size-24);
        --glyph-size: var(--size-15);
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
    }

    .backlinks {
        display: flex;
        flex-direction: column;
        gap: var(--size-15);
        width: 100%;
    }

    .outline {
        display: flex;
        flex-direction: column;
        gap: var(--size-7);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }
</style>
