<script lang="ts">
    import type { Snippet } from "svelte";

    interface Props {
        // Names the title and the text, as `id-title` and `id-text`, for the control to point at.
        id?: string;
        title?: string;
        text?: string;
        // A small control right after the text, such as one that copies it.
        beside?: Snippet;
        // The control at the end, such as a switch.
        end?: Snippet;
    }
    let { id, title = "", text = "", beside, end }: Props = $props();
</script>

<div class="setting">
    <div class="words">
        <span class="title" id={id && `${id}-title`}>{title}</span>
        {#if beside}
            <div class="beside">
                <p id={id && `${id}-text`}>{text}</p>
                {@render beside()}
            </div>
        {:else if text}
            <p id={id && `${id}-text`}>{text}</p>
        {/if}
    </div>
    {@render end?.()}
</div>

<style>
    .setting {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-24);
        width: 100%;
        padding: var(--size-14) var(--size-20);
    }

    .words {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-1);
        min-width: 0;
    }

    .beside {
        display: flex;
        align-items: center;
        gap: var(--size-8);
    }

    .title {
        color: var(--color-ink);
        font-size: var(--type-15);
        line-height: var(--leading-22);
    }

    p {
        margin: 0;
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }
</style>
