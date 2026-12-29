<script lang="ts">
    import type { Snippet } from "svelte";
    import PopMenu from "../groups/PopMenu.svelte";

    interface Props {
        label?: string;
        // The choices. Each of them has the role "option".
        children?: Snippet;
        // Whether Tab leads to the whole search.
        everything?: boolean;
    }
    let { label = "Link to a note", children, everything = false }: Props = $props();
</script>

<div class="link-picker">
    <PopMenu role="listbox" {label}>
        {@render children?.()}
        <div class="hint" role="presentation">
            <span>Enter to link</span>
            <span>Ctrl+Enter new note</span>
            {#if everything}
                <span>Tab to search everything</span>
            {/if}
        </div>
    </PopMenu>
</div>

<style>
    .link-picker {
        --width-pop: var(--width-picker);
        display: flex;
        flex: none;
        flex-direction: column;
        max-width: 100%;
        max-height: 100%;
    }

    .link-picker :global([role="option"][aria-selected="true"]) {
        background: var(--color-hair);
    }

    .link-picker :global([role="option"][aria-selected="true"] .keys) {
        color: var(--color-soft);
    }

    .hint {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: var(--size-6);
        width: 100%;
        padding: var(--size-9) var(--size-11) var(--size-3);
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }
</style>
