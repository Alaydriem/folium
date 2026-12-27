<script lang="ts">
    import type { Snippet } from "svelte";
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";

    interface Props {
        // A page has a back button. A main view has a large title.
        kind?: "page" | "home";
        title?: string;
        onback?: () => void;
        // Gives the row a button for the menu.
        onmore?: (event: MouseEvent) => void;
        back?: Snippet;
        // Takes the place of the title, for a search field.
        middle?: Snippet;
        end?: Snippet;
    }
    let { kind = "page", title = "", onback, onmore, back, middle, end }: Props = $props();
</script>

<header class={["phone-top", kind]}>
    {#if kind === "page"}
        {#if back}
            {@render back()}
        {:else}
            <RoundButton aria-label="Back" onclick={onback}>
                {#snippet icon()}<Glyph name="back" color="currentColor" />{/snippet}
            </RoundButton>
        {/if}
    {/if}
    <div class="middle">
        {#if middle}
            {@render middle()}
        {:else if kind === "home"}
            <h1>{title}</h1>
        {:else}
            <span class="title">{title}</span>
        {/if}
    </div>
    {#if end}
        {@render end()}
    {:else if onmore}
        <RoundButton aria-label="More" aria-haspopup="menu" onclick={onmore}>
            {#snippet icon()}<Glyph name="more" color="currentColor" />{/snippet}
        </RoundButton>
    {/if}
</header>

<style>
    .phone-top {
        --round-size: var(--size-44);
        --glyph-size: var(--size-23);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-6);
        width: 100%;
        height: var(--size-52);
    }

    /* The arrow of the back button lines up with the text below. */
    .page {
        width: calc(100% + 2 * var(--size-10));
        margin: 0 calc(-1 * var(--size-10));
    }

    .home {
        width: calc(100% + var(--size-10));
        margin-right: calc(-1 * var(--size-10));
    }

    .middle {
        display: flex;
        flex: 1;
        align-items: center;
        min-width: 0;
    }

    .title,
    h1 {
        margin: 0;
        overflow: hidden;
        color: var(--color-ink);
        font-weight: 700;
        letter-spacing: var(--tracking-head);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .title {
        font-size: var(--type-17);
        line-height: var(--leading-24);
    }

    h1 {
        font-size: var(--type-24);
        line-height: var(--leading-32);
    }
</style>
