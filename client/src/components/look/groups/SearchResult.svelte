<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLButtonAttributes } from "svelte/elements";
    import Glyph from "../parts/Glyph.svelte";
    import type { GlyphName } from "../parts/GlyphName";
    import type { TextPart } from "./TextPart";

    interface Props extends HTMLButtonAttributes {
        title?: string;
        // The folders that hold it.
        place?: string;
        // The sentence, in pieces. A found piece stands out.
        parts?: TextPart[];
        selected?: boolean;
        // How many matches the text holds. Zero shows nothing.
        count?: number;
        icon?: Snippet;
        // Says what a hit that is no note is, where the icon does not.
        kind?: { glyph: GlyphName; label: string; color: string };
    }
    let {
        title = "",
        place = "",
        parts = [],
        selected = false,
        count = 0,
        icon,
        kind,
        class: extra,
        ...rest
    }: Props = $props();
</script>

<button
    type="button"
    role="option"
    aria-selected={selected}
    {...rest}
    class={["result", { selected }, extra]}
>
    <span class="kind">
        {#if icon}{@render icon()}{:else}<Glyph name="note" color="currentColor" />{/if}
    </span>
    <span class="words">
        <span class="head">
            <span class="title">{title}</span>
            {#if kind}
                <span class="mark-kind" role="img" aria-label={kind.label}>
                    <Glyph name={kind.glyph} color={kind.color} />
                </span>
            {/if}
            <span class="place">{place}</span>
        </span>
        {#if parts.length}
            <span class="sentence">
                {#each parts as part, i (i)}{#if part.found}<mark>
                            {part.text}
                        </mark>{:else}{part.text}{/if}{/each}
            </span>
        {/if}
    </span>
    {#if count}
        <span class="count" title={count === 1 ? "1 match" : `${count} matches`}>{count}</span>
    {/if}
</button>

<style>
    .result {
        --glyph-size: var(--size-19);
        display: flex;
        flex: none;
        align-items: flex-start;
        gap: var(--size-13);
        width: 100%;
        padding: var(--size-10) var(--size-13);
        border-radius: var(--radius-result);
    }

    .kind {
        display: flex;
        flex: none;
        color: var(--color-soft);
    }

    .words {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-2);
        min-width: 0;
    }

    .head {
        display: flex;
        align-items: baseline;
        gap: var(--size-10);
        width: 100%;
    }

    .title {
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .mark-kind {
        --glyph-size: var(--size-14);
        display: flex;
        flex: none;
        align-self: center;
    }

    .place {
        flex: 1 1 0;
        min-width: 0;
        overflow: hidden;
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .count {
        flex: none;
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-20);
        font-variant-numeric: lining-nums tabular-nums;
    }

    .sentence {
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        overflow-wrap: anywhere;
    }

    mark {
        background: transparent;
        color: var(--color-accent);
    }

    .selected {
        background: var(--color-accent-wash);
    }

    /* The quiet color is too faint on the wash. */
    .selected .place,
    .selected .count {
        color: var(--color-soft);
    }

    @media (hover: hover) {
        .result:hover:not(.selected, :disabled) {
            background: var(--color-lift);
        }

        .result:hover .place {
            color: var(--color-soft);
        }
    }

    .result:active:not(.selected, :disabled) {
        background: var(--color-hair);
    }
</style>
