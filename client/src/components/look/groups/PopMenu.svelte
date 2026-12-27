<script lang="ts">
    import { onMount, untrack } from "svelte";
    import type { Snippet } from "svelte";
    import type { HTMLAttributes } from "svelte/elements";
    import { Menu } from "../../../js/app/overlay/Menu";

    interface Props extends HTMLAttributes<HTMLDivElement> {
        // The name of the menu.
        label?: string;
        role?: "menu" | "listbox";
        // Given when the menu handles its own keys. Without it the holder does that.
        onclose?: () => void;
        children?: Snippet;
    }
    let { label, role = "menu", onclose, children, class: extra, ...rest }: Props = $props();

    let root: HTMLDivElement;

    onMount(() => {
        const close = untrack(() => onclose);
        if (!close) return;
        const keys = new Menu(root, { close: () => onclose?.(), back: () => false });
        keys.focusFirst();
        return () => keys.destroy();
    });
</script>

<div class="root" role="presentation" bind:this={root}>
    <div {...rest} {role} aria-label={label} class={["pop", extra]} data-menu-level>
        {@render children?.()}
    </div>
</div>

<style>
    .root {
        display: contents;
    }

    .pop {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-1);
        width: var(--width-pop);
        max-width: 100%;
        max-height: 100%;
        padding: var(--size-7);
        overflow-y: auto;
        border-radius: var(--radius-card);
        background: var(--color-lift);
        box-shadow: var(--shadow-pop);
    }

    /* The focus of a menu item is its ground, as under the pointer. */
    .pop :global([role^="menuitem"]:focus) {
        background: var(--color-hair);
    }
</style>
