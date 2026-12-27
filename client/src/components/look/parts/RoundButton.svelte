<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLButtonAttributes } from "svelte/elements";
    import Glyph from "./Glyph.svelte";

    // The caller gives an aria-label, because the button has no text.
    interface Props extends HTMLButtonAttributes {
        kind?: "plain" | "raised" | "main";
        icon?: Snippet;
    }
    let { kind = "plain", icon, class: extra, ...rest }: Props = $props();
</script>

<button type="button" {...rest} class={["round", kind, extra]}>
    {#if icon}{@render icon()}{:else}<Glyph name="search" color="currentColor" />{/if}
</button>

<style>
    .round {
        --glyph-size: calc(var(--round-size, var(--size-32)) * 0.55);
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--round-size, var(--size-32));
        height: var(--round-size, var(--size-32));
        border-radius: var(--radius-round);
        color: var(--color-ink);
    }

    .raised {
        background: var(--color-raised-on-picture);
    }

    .main {
        background: var(--color-accent);
        color: var(--color-on-accent);
        box-shadow: var(--shadow-main);
    }

    @media (hover: hover) {
        .plain:hover:not(:disabled) {
            background: var(--color-lift);
        }

        .raised:hover:not(:disabled) {
            background: var(--color-surface);
        }

        .main:hover:not(:disabled) {
            background: var(--color-accent-hover);
        }
    }

    .plain:active:not(:disabled) {
        background: var(--color-hair);
    }

    .main:active:not(:disabled) {
        background: var(--color-accent-press);
    }

    @media (pointer: coarse) {
        .round {
            min-width: var(--size-touch);
            min-height: var(--size-touch);
        }
    }
</style>
