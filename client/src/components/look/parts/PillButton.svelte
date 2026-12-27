<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLButtonAttributes } from "svelte/elements";

    interface Props extends HTMLButtonAttributes {
        label?: string;
        kind?: "main" | "quiet" | "danger";
        // The ground under the button. A quiet or danger button on a lift ground uses hair.
        on?: "surface" | "lift";
        icon?: Snippet;
        // Takes the place of the label.
        children?: Snippet;
    }
    let {
        label = "Open note",
        kind = "main",
        on = "surface",
        icon,
        children,
        class: extra,
        ...rest
    }: Props = $props();
</script>

<button type="button" {...rest} class={["pill", kind, on, extra]}>
    {@render icon?.()}
    {#if children}{@render children()}{:else}<span>{label}</span>{/if}
</button>

<style>
    .pill {
        --glyph-size: var(--size-16);
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        gap: var(--size-8);
        height: var(--size-36);
        padding: 0 var(--size-18);
        border-radius: var(--radius-round);
        font-size: var(--type-13);
        font-weight: 700;
        line-height: var(--leading-20);
        white-space: nowrap;
    }

    .quiet {
        background: var(--color-lift);
        color: var(--color-ink);
    }

    .danger {
        background: var(--color-lift);
        color: var(--color-clay);
    }

    .quiet.lift,
    .danger.lift {
        background: var(--color-hair);
    }

    .main {
        background: var(--color-accent);
        color: var(--color-on-accent);
    }

    @media (hover: hover) {
        .quiet:hover:not(:disabled),
        .danger:hover:not(:disabled) {
            background: var(--color-hair);
        }

        .quiet.lift:hover:not(:disabled),
        .danger.lift:hover:not(:disabled) {
            background: var(--color-press);
        }

        .main:hover:not(:disabled) {
            background: var(--color-accent-hover);
        }
    }

    .quiet:active:not(:disabled),
    .danger:active:not(:disabled) {
        background: var(--color-press);
    }

    .main:active:not(:disabled) {
        background: var(--color-accent-press);
    }

    /* The icon of a part inside a button takes the color of the words. */
    .pill :global(svg) {
        color: inherit;
    }

    @media (pointer: coarse) {
        .pill {
            min-height: var(--size-touch);
        }
    }

    @container folium (max-width: 559.98px) {
        .pill {
            height: var(--size-48);
            padding: 0 var(--size-24);
            font-size: var(--type-15);
        }
    }
</style>
