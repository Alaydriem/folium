<script lang="ts">
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";

    interface Props {
        name?: string;
        // A CSS color value made of a token.
        color?: string;
        // The state of the sync, in words.
        detail?: string;
        note?: string;
        selected?: boolean;
        onchoose?: () => void;
        // Gives the card a button for its menu.
        onmore?: (event: MouseEvent) => void;
    }
    let {
        name = "",
        color = "var(--color-accent)",
        detail = "",
        note = "",
        selected = false,
        onchoose,
        onmore,
    }: Props = $props();
</script>

<div class={["repo-card", { selected }]}>
    <button type="button" class="choose" aria-current={selected} onclick={onchoose}>
        <span class="mark" aria-hidden="true" style:background={color}></span>
        <span class="words">
            <span class="name">{name}</span>
            <span class="detail">{detail}</span>
            <span class="note">{note}</span>
        </span>
    </button>
    {#if onmore}
        <span class="more">
            <RoundButton aria-label="More for {name}" aria-haspopup="menu" onclick={onmore}>
                {#snippet icon()}<Glyph name="more" />{/snippet}
            </RoundButton>
        </span>
    {/if}
</div>

<style>
    .repo-card {
        display: flex;
        flex: none;
        align-items: flex-start;
        width: 100%;
        min-width: 0;
        border-radius: var(--radius-card);
    }

    .selected {
        background: var(--color-lift);
    }

    .choose {
        display: flex;
        flex: 1;
        align-items: flex-start;
        gap: var(--size-13);
        min-width: 0;
        padding: var(--size-14) var(--size-16);
        border-radius: var(--radius-card);
    }

    .mark {
        flex: none;
        width: var(--size-22);
        height: var(--size-22);
        border-radius: var(--size-20) var(--size-20) var(--size-20) var(--size-4);
    }

    .words {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-1);
        min-width: 0;
    }

    .name,
    .detail,
    .note {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .name {
        color: var(--color-ink);
        font-size: var(--type-15);
        font-weight: 700;
        line-height: var(--leading-22);
    }

    .detail {
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--size-19);
    }

    .note {
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .selected .note {
        color: var(--color-soft);
    }

    .more {
        display: flex;
        flex: none;
        padding: var(--size-14) var(--size-10) 0 0;
    }

    @media (hover: hover) {
        .repo-card:not(.selected) .choose:hover {
            background: var(--color-lift);
        }

        .repo-card:not(.selected) .choose:hover .note {
            color: var(--color-soft);
        }
    }
</style>
