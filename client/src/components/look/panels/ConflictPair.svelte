<script lang="ts">
    import type { Snippet } from "svelte";
    import PillButton from "../parts/PillButton.svelte";

    interface Props {
        leftTitle?: string;
        leftMeta?: string;
        rightTitle?: string;
        rightMeta?: string;
        // The lines that both sides hold, around the changed ones.
        before?: string;
        mine?: string;
        theirs?: string;
        after?: string;
        busy?: boolean;
        // Take the place of the plain lines of a side, such as to mark the words that differ.
        leftLines?: Snippet;
        rightLines?: Snippet;
        onleft?: () => void;
        onright?: () => void;
        leftAction?: Snippet;
        rightAction?: Snippet;
    }
    let {
        leftTitle = "",
        leftMeta = "",
        rightTitle = "",
        rightMeta = "",
        before = "",
        mine = "",
        theirs = "",
        after = "",
        busy = false,
        leftLines,
        rightLines,
        onleft,
        onright,
        leftAction,
        rightAction,
    }: Props = $props();
</script>

{#snippet side(
    title: string,
    meta: string,
    changed: string,
    tone: string,
    lines: Snippet | undefined,
    action: Snippet | undefined,
    onuse: (() => void) | undefined,
)}
    <div class="side">
        <div class="head">
            <span class="title">{title}</span>
            <span class="meta">{meta}</span>
        </div>
        <div class="text">
            {#if lines}
                <div class={["changed", tone]}>{@render lines()}</div>
            {:else}
                {#if before}<p>{before}</p>{/if}
                <p class={["changed", tone]}>{changed || "Without these lines."}</p>
                {#if after}<p>{after}</p>{/if}
            {/if}
        </div>
        <div class="action">
            {#if action}
                {@render action()}
            {:else}
                <PillButton kind="quiet" label="Use this one" disabled={busy} onclick={onuse} />
            {/if}
        </div>
    </div>
{/snippet}

<div class="conflict-pair">
    {@render side(leftTitle, leftMeta, mine, "mine", leftLines, leftAction, onleft)}
    {@render side(rightTitle, rightMeta, theirs, "theirs", rightLines, rightAction, onright)}
</div>

<style>
    .conflict-pair {
        display: flex;
        flex: none;
        align-items: stretch;
        gap: var(--size-14);
        width: 100%;
    }

    .side {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-12);
        min-width: 0;
        padding: var(--size-16);
        border-radius: var(--radius-card);
        background: var(--color-base);
    }

    .head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--size-8);
        width: 100%;
        padding: 0 var(--size-12);
    }

    .title {
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .meta {
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .text {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-4);
        width: 100%;
    }

    p {
        margin: 0;
        padding: 0 var(--size-12);
        color: var(--color-quiet);
        font-size: var(--type-14);
        line-height: var(--leading-24);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }

    div.changed {
        padding-inline: var(--size-12);
        color: var(--color-ink);
        font-size: var(--type-14);
        line-height: var(--leading-24);
        overflow-wrap: anywhere;
    }

    .changed {
        padding-block: var(--size-6);
        border-radius: var(--radius-menu);
        color: var(--color-ink);
    }

    .mine {
        background: var(--color-accent-wash);
    }

    .theirs {
        background: var(--color-lift);
    }

    .action {
        display: flex;
        justify-content: flex-end;
        width: 100%;
    }

    @container folium (max-width: 559.98px) {
        .conflict-pair {
            flex-direction: column;
        }
    }
</style>
