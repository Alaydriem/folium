<script lang="ts">
    import type { HTMLButtonAttributes } from "svelte/elements";
    import Dot from "../parts/Dot.svelte";

    interface Props extends HTMLButtonAttributes {
        title?: string;
        // A CSS color value made of a token.
        color?: string;
        // The sentence that holds the link, in three parts.
        before?: string;
        link?: string;
        after?: string;
    }
    let {
        title = "Tomato",
        color = "var(--color-leaf)",
        before = "",
        link = "",
        after = "",
        class: extra,
        ...rest
    }: Props = $props();
</script>

<button type="button" {...rest} class={["backlink", extra]}>
    <span class="head"><Dot {color} /><span class="title">{title}</span></span>
    <span class="sentence">{before}<span class="link">{link}</span>{after}</span>
</button>

<style>
    .backlink {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-3);
        width: 100%;
        border-radius: var(--radius-row);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .head {
        display: flex;
        align-items: center;
        gap: var(--size-9);
    }

    .title {
        color: var(--color-ink);
        font-weight: 700;
    }

    .sentence {
        color: var(--color-soft);
    }

    .link {
        color: var(--color-accent);
    }

    @media (hover: hover) {
        .backlink:hover {
            background: var(--color-lift);
        }
    }

    .backlink:active {
        background: var(--color-hair);
    }
</style>
