<script lang="ts">
    import type { Snippet } from "svelte";
    import Glyph from "../parts/Glyph.svelte";
    import PillButton from "../parts/PillButton.svelte";

    interface Props {
        title?: string;
        // The folder of a deleted file. Empty for a sync.
        folder?: string;
        // Who deleted it and the days left, or the device and the files.
        detail?: string;
        actionLabel?: string;
        busy?: boolean;
        onaction?: () => void;
        // Makes the whole row a button, with an arrow in place of its own.
        onopen?: () => void;
        icon?: Snippet;
        action?: Snippet;
    }
    let {
        title = "",
        folder = "",
        detail = "",
        actionLabel = "Bring back",
        busy = false,
        onaction,
        onopen,
        icon,
        action,
    }: Props = $props();
</script>

{#snippet about()}
    {#if icon}{@render icon()}{:else}<Glyph name="trash" color="var(--color-quiet)" />{/if}
    <span class="words">
        <span class="name">
            <span class="title">{title}</span>
            {#if folder}<span class="folder">{folder}</span>{/if}
        </span>
        <span class="detail">{detail}</span>
    </span>
{/snippet}

{#if onopen}
    <button type="button" class="history-row open" onclick={onopen}>
        {@render about()}
        <Glyph name="right" color="var(--color-quiet)" />
    </button>
{:else}
    <div class="history-row">
        {@render about()}
        {#if action}
            {@render action()}
        {:else}
            <PillButton kind="quiet" label={actionLabel} disabled={busy} onclick={onaction} />
        {/if}
    </div>
{/if}

<style>
    .history-row {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-14);
        width: 100%;
        padding: var(--size-11) var(--size-12) var(--size-11) var(--size-16);
    }

    .open {
        color: inherit;
        font: inherit;
        text-align: left;
    }

    @media (hover: hover) {
        .open:hover {
            background: var(--color-lift);
        }
    }

    .open:active {
        background: var(--color-hair);
    }

    .words {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-1);
        min-width: 0;
    }

    .name {
        display: flex;
        align-items: baseline;
        gap: var(--size-8);
        width: 100%;
    }

    .title,
    .folder {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .title {
        min-width: 0;
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .folder {
        flex: 0 2 auto;
        min-width: 0;
    }

    .folder,
    .detail {
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }
</style>
