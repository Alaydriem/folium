<script lang="ts">
    import type { Snippet } from "svelte";
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";

    interface Props {
        // A page has a back button. A main view has a large title, and one when it can go back.
        kind?: "page" | "home";
        title?: string;
        // The second line under the title of a page.
        line?: string;
        // Which end of a second line that is too long is cut.
        cut?: "start" | "end";
        onback?: () => void;
        // Makes the title of a page a button that opens its headings.
        onheadings?: () => void;
        // Gives the row a button for the menu.
        onmore?: (event: MouseEvent) => void;
        // Takes the place of the title, for a search field.
        middle?: Snippet;
        end?: Snippet;
    }
    let {
        kind = "page",
        title = "",
        line = "",
        cut = "end",
        onback,
        onheadings,
        onmore,
        middle,
        end,
    }: Props = $props();

    const hint = $props.id();
</script>

{#snippet words()}
    <span class="title">{title}</span>
    {#if line}
        <span class="under">
            <span class={["line", cut]} id={hint}><bdi>{line}</bdi></span>
            {#if onheadings}<Glyph name="down" color="var(--color-quiet)" />{/if}
        </span>
    {/if}
{/snippet}

<header class={["phone-top", kind, { backed: kind === "home" && onback }]}>
    {#if kind === "page" || onback}
        <RoundButton aria-label="Back" onclick={onback}>
            {#snippet icon()}<Glyph name="back" color="currentColor" />{/snippet}
        </RoundButton>
    {/if}
    <div class="middle">
        {#if middle}
            {@render middle()}
        {:else if kind === "home"}
            <h1>{title}</h1>
        {:else if onheadings}
            <button
                type="button"
                class="names"
                aria-label="Headings of {title}"
                aria-describedby={line ? hint : undefined}
                aria-haspopup="dialog"
                onclick={onheadings}
            >
                {@render words()}
            </button>
        {:else}
            <div class="names">{@render words()}</div>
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
    /* The buttons reach past the edge of the page, so that their glyphs stand on it. */
    .phone-top {
        --round-size: var(--size-48);
        --pull: calc((var(--size-22) - var(--size-48)) / 2);
        display: flex;
        flex: none;
        align-items: center;
        width: 100%;
        /* A least height: with large text the two lines of a page need more, and in a fixed
           height they would reach up under the clock. */
        min-height: var(--height-bar-phone);
        padding-block: var(--size-4);
    }

    .phone-top :global(button.round) {
        --glyph-size: var(--size-22);
    }

    .page {
        width: calc(100% - 2 * var(--pull));
        margin: 0 var(--pull);
    }

    .home {
        width: calc(100% - var(--pull));
        margin-right: var(--pull);
    }

    .backed {
        width: calc(100% - 2 * var(--pull));
        margin-left: var(--pull);
    }

    .middle {
        display: flex;
        flex: 1;
        align-items: center;
        min-width: 0;
    }

    .names {
        display: flex;
        flex: 1;
        flex-direction: column;
        justify-content: center;
        min-width: 0;
        min-height: var(--size-48);
    }

    button.names {
        border-radius: var(--radius-row);
    }

    button.names:active {
        background: var(--color-hair);
    }

    .title,
    h1 {
        max-width: 100%;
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

    .under {
        --glyph-size: var(--size-12);
        display: flex;
        align-items: center;
        gap: var(--size-4);
        max-width: 100%;
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .line {
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    /* The box runs from the right, so the cut and its dots are at the left. */
    .start {
        direction: rtl;
    }

    .start bdi {
        direction: ltr;
    }
</style>
