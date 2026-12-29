<script lang="ts">
    import type { HTMLButtonAttributes } from "svelte/elements";
    import Glyph from "../parts/Glyph.svelte";

    // Other attributes go to the tab button.
    interface Props extends HTMLButtonAttributes {
        label?: string;
        selected?: boolean;
        // A pinned tab has no close button. The pin in its place lets it go.
        pinned?: boolean;
        // The color of the notebook of the file, shown before the name.
        dot?: string;
        onunpin?: () => void;
        onselect?: () => void;
        onclose?: () => void;
    }
    let {
        label = "Water plan",
        selected = true,
        pinned = false,
        dot,
        onunpin,
        onselect,
        onclose,
        class: extra,
        ...rest
    }: Props = $props();
</script>

<div class={["tab", { selected }, extra]} role="presentation">
    <button
        type="button"
        {...rest}
        class="select"
        role="tab"
        aria-selected={selected}
        onclick={onselect}
    >
        {#if dot}<span class="dot" style:background={dot}></span>{/if}
        {label}
    </button>
    {#if pinned}
        <button type="button" class="close" aria-label="Unpin {label}" onclick={onunpin}>
            <Glyph name="pin" color="currentColor" />
        </button>
    {:else if selected}
        <button type="button" class="close" aria-label="Close {label}" onclick={onclose}>
            <Glyph name="close" color="currentColor" />
        </button>
    {/if}
</div>

<style>
    .tab {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-2);
        height: var(--size-32);
        min-width: 0;
        border-radius: var(--radius-row);
    }

    .select {
        height: 100%;
        min-width: 0;
        max-width: var(--width-tab);
        padding: 0 var(--size-6);
        overflow: hidden;
        border-radius: var(--radius-row);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .dot {
        display: inline-block;
        width: var(--size-8);
        height: var(--size-8);
        margin-right: var(--size-6);
        border-radius: var(--radius-round);
    }

    .selected .select {
        color: var(--color-ink);
        font-weight: 700;
    }

    .close {
        --glyph-size: var(--size-12);
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--size-24);
        height: var(--size-24);
        margin-left: calc(-1 * var(--size-6));
        border-radius: var(--radius-round);
        color: var(--color-quiet);
    }

    @media (hover: hover) {
        /* One ground holds the name and the close button. */
        .tab:has(button:hover) {
            background: var(--color-lift);
        }

        .close:hover {
            background: var(--color-hair);
        }
    }

    .select:active,
    .close:active {
        background: var(--color-hair);
    }

    @media (pointer: coarse) {
        .tab {
            height: var(--size-touch);
        }

        .close {
            width: var(--size-touch);
            height: var(--size-touch);
        }
    }
</style>
