<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLButtonAttributes } from "svelte/elements";
    import Preview from "../parts/Preview.svelte";

    interface Props extends HTMLButtonAttributes {
        title?: string;
        // Which notes use it.
        used?: string;
        picture?: Snippet;
    }
    let { title = "", used = "", picture, class: extra, ...rest }: Props = $props();
</script>

<button type="button" aria-label={title} {...rest} class={["artifact-card", extra]}>
    {#if picture}{@render picture()}{:else}<Preview />{/if}
    <span class="words">
        <span class="title">{title}</span>
        {#if used}<span class="used">{used}</span>{/if}
    </span>
</button>

<style>
    .artifact-card {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-11);
        width: 100%;
        min-width: 0;
        border-radius: var(--radius-card);
    }

    .words {
        display: flex;
        flex-direction: column;
        gap: var(--size-1);
        width: 100%;
        min-width: 0;
    }

    .title,
    .used {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .title {
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .used {
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--size-19);
    }

    @media (hover: hover) {
        .artifact-card:hover .title {
            text-decoration: underline;
        }
    }
</style>
