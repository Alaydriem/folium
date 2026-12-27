<script lang="ts">
    import type { Snippet } from "svelte";
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";

    interface Props {
        title?: string;
        // The folder that the artifact lies in.
        place?: string;
        onreload?: () => void;
        onexpand?: () => void;
        // The page itself, under the bar.
        children?: Snippet;
    }
    let { title = "", place = "", onreload, onexpand, children }: Props = $props();
</script>

<div class="embed">
    <div class="bar">
        <Glyph name="artifact" color="var(--color-clay)" />
        <span class="title">{title}</span>
        <span class="place">{place}</span>
        <RoundButton aria-label="Reload" onclick={onreload}>
            {#snippet icon()}<Glyph name="sync" />{/snippet}
        </RoundButton>
        <RoundButton aria-label="Expand" onclick={onexpand}>
            {#snippet icon()}<Glyph name="expand" />{/snippet}
        </RoundButton>
    </div>
    {@render children?.()}
</div>

<style>
    .embed {
        display: flex;
        flex: none;
        flex-direction: column;
        width: 100%;
        padding-bottom: var(--size-14);
        overflow: hidden;
        border-radius: var(--radius-card);
        background: var(--color-base);
    }

    .bar {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-10);
        min-height: var(--size-48);
        padding: 0 var(--size-12) 0 var(--size-18);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .title {
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        color: var(--color-ink);
        font-weight: 700;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .place {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        color: var(--color-quiet);
        white-space: nowrap;
        text-overflow: ellipsis;
    }
</style>
