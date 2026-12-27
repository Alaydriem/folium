<script lang="ts">
    import type { Snippet } from "svelte";

    interface Props {
        title: string;
        message?: string;
        children?: Snippet;
    }
    let { title, message = "", children }: Props = $props();
</script>

<div class="state">
    <h2>{title}</h2>
    {#if message}<p>{message}</p>{/if}
    {@render children?.()}
</div>

<style>
    .state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--size-14);
        height: 100%;
        padding: var(--size-26);
        text-align: center;
    }

    h2 {
        margin: 0;
        max-width: 100%;
        font-family: var(--font-writer);
        font-size: var(--text-section);
        line-height: var(--leading-36);
        overflow-wrap: anywhere;
    }

    p {
        margin: 0;
        color: var(--color-soft);
    }
</style>
