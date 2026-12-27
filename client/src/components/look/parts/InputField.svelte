<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLInputAttributes } from "svelte/elements";
    import Glyph from "./Glyph.svelte";

    interface Props extends Omit<HTMLInputAttributes, "value" | "size"> {
        value?: string;
        // The hint that shows while nothing is typed.
        placeholder?: string;
        // The name for a screen reader, when the hint is not enough.
        label?: string;
        icon?: Snippet;
    }
    let {
        value = $bindable(""),
        placeholder = "Search notes and artifacts",
        label,
        icon,
        class: extra,
        ...rest
    }: Props = $props();
</script>

<label class={["field", extra]}>
    <span class="kind">
        {#if icon}{@render icon()}{:else}<Glyph name="search" color="currentColor" />{/if}
    </span>
    <input type="text" aria-label={label ?? placeholder} {placeholder} {...rest} bind:value />
</label>

<style>
    .field {
        --glyph-size: var(--size-17);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-10);
        width: 100%;
        height: var(--size-38);
        padding: 0 var(--size-14);
        border-radius: var(--radius-round);
        background: var(--color-lift);
    }

    /* The ring goes around the whole field, not around the text in it. */
    .field:focus-within {
        outline: var(--focus-ring);
        outline-offset: var(--focus-space);
    }

    @media (hover: hover) {
        .field:hover:not(:has(input:disabled)) {
            background: var(--color-hair);
        }
    }

    .field:active:not(:has(input:disabled)) {
        background: var(--color-press);
    }

    .field:has(input:disabled) {
        opacity: var(--opacity-disabled);
    }

    /* A field with no icon has no room for one. */
    .kind:empty {
        display: none;
    }

    .kind {
        display: flex;
        flex: none;
        color: var(--color-quiet);
    }

    input {
        flex: 1;
        min-width: 0;
        height: 100%;
        color: var(--color-ink);
        caret-color: var(--color-accent);
        font-size: var(--type-13);
        line-height: var(--leading-22);
    }

    .field input:focus-visible {
        outline: 0;
    }

    input::placeholder {
        color: var(--color-quiet);
        opacity: 1;
    }

    @media (pointer: coarse) {
        .field {
            min-height: var(--size-touch);
        }
    }

    @container folium (max-width: 559.98px) {
        .field {
            --glyph-size: var(--size-21);
            gap: var(--size-13);
            height: var(--size-52);
            padding-left: var(--size-18);
        }

        input {
            font-size: var(--type-16);
        }
    }
</style>
