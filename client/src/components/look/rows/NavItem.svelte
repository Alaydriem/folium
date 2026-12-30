<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLButtonAttributes } from "svelte/elements";
    import Glyph from "../parts/Glyph.svelte";

    interface Props extends HTMLButtonAttributes {
        label?: string;
        selected?: boolean;
        // A row of the side panel, or an item of the menu at the foot of a phone.
        layout?: "row" | "dock";
        icon?: Snippet;
    }
    let {
        label = "Files",
        selected = false,
        layout = "row",
        icon,
        class: extra,
        ...rest
    }: Props = $props();
</script>

<button
    type="button"
    {...rest}
    class={["item", layout, { selected }, extra]}
    aria-current={selected ? "page" : undefined}
>
    <span class="kind">
        {#if icon}{@render icon()}{:else}<Glyph name="files" color="currentColor" />{/if}
    </span>
    <span class="label">{label}</span>
</button>

<style>
    .item {
        display: flex;
        flex: none;
        align-items: center;
        color: var(--color-soft);
    }

    .kind {
        display: flex;
        flex: none;
    }

    .label {
        white-space: nowrap;
    }

    .row {
        --glyph-size: var(--size-18);
        gap: var(--size-11);
        width: 100%;
        height: var(--size-32);
        padding: 0 var(--size-9);
        border-radius: var(--radius-control);
    }

    .row .label {
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .row.selected {
        color: var(--color-ink);
    }

    .row.selected .kind {
        color: var(--color-accent);
    }

    .row.selected .label {
        font-weight: 700;
    }

    .dock {
        --glyph-size: var(--size-22);
        flex-direction: column;
        justify-content: center;
        gap: var(--size-2);
        width: var(--size-66);
        min-height: var(--size-52);
        border-radius: var(--size-27);
    }

    /* A word that is wider than its item would lie over the next one. */
    .dock .label {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: var(--type-11);
        line-height: var(--leading-14);
    }

    .dock.selected {
        background: var(--color-accent-wash);
        color: var(--color-accent);
    }

    @media (hover: hover) {
        .item:hover:not(.dock.selected, :disabled) {
            background: var(--color-lift);
        }
    }

    .item:active:not(.dock.selected, :disabled) {
        background: var(--color-hair);
    }

    @media (pointer: coarse) {
        .row {
            min-height: var(--size-touch);
        }
    }
</style>
