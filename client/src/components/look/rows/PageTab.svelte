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
        // The side of a split that the tab is on.
        side?: "left" | "right";
        onunpin?: () => void;
        onselect?: () => void;
        onclose?: () => void;
    }
    let {
        label = "Water plan",
        selected = true,
        pinned = false,
        dot,
        side,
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
        {#if side}<span class={["half", side]} aria-hidden="true"></span>{/if}
        {#if dot}<span class="dot" style:background={dot}></span>{/if}
        {label}
        {#if side}<span class="said">{side} side</span>{/if}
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
        position: relative;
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

    /* A box with the half of its side filled. */
    .half {
        display: inline-block;
        box-sizing: border-box;
        width: var(--size-12);
        height: var(--size-10);
        margin-right: var(--size-6);
        border: var(--size-1) solid var(--color-quiet);
        border-radius: var(--size-2);
    }

    .half.left {
        background: linear-gradient(to right, var(--color-quiet) 50%, transparent 50%);
    }

    .half.right {
        background: linear-gradient(to left, var(--color-quiet) 50%, transparent 50%);
    }

    /* For a screen reader only. */
    .said {
        position: absolute;
        width: var(--size-1);
        height: var(--size-1);
        overflow: hidden;
        clip-path: inset(50%);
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
