<script lang="ts">
    import { onMount, untrack } from "svelte";
    import { FocusTrap } from "../../../js/app/overlay/FocusTrap";
    import { Modal } from "../../../js/app/overlay/Modal";
    import Glyph from "../parts/Glyph.svelte";
    import type { CoverPicture } from "./CoverPicture";

    interface Props {
        pictures?: CoverPicture[];
        // The path of the chosen picture, or null for none.
        selected?: string | null;
        onpick?: (path: string | null) => void;
        onclose?: () => void;
    }
    let { pictures = [], selected = null, onpick, onclose }: Props = $props();

    let card: HTMLDivElement;

    onMount(() => {
        if (!untrack(() => onclose)) return;
        const first = card.querySelector<HTMLElement>(FocusTrap.FOCUSABLE) ?? card;
        const modal = new Modal(card, first, () => onclose?.());
        return () => modal.destroy();
    });
</script>

<div class="cover-picker" role="dialog" aria-label="Choose a cover" tabindex="-1" bind:this={card}>
    <span class="title">Choose a cover</span>
    <div class="pictures">
        {#each pictures as picture (picture.path)}
            <button
                type="button"
                class="tile"
                aria-pressed={picture.path === selected}
                aria-label={picture.name}
                onclick={() => onpick?.(picture.path)}
            >
                <span class="frame" style:background-image="url(&quot;{picture.image}&quot;)"
                ></span>
                <span class="name">{picture.name}</span>
            </button>
        {/each}
        <button
            type="button"
            class="tile"
            aria-pressed={selected === null}
            aria-label="None"
            onclick={() => onpick?.(null)}
        >
            <span class="frame none"><Glyph name="close" color="var(--color-quiet)" /></span>
            <span class="name">None</span>
        </button>
    </div>
</div>

<style>
    .cover-picker {
        --glyph-size: var(--size-20);
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-12);
        width: var(--width-cover-picker);
        max-width: 100%;
        max-height: 100%;
        padding: var(--size-16);
        overflow-y: auto;
        border-radius: var(--radius-card);
        background: var(--color-lift);
        box-shadow: var(--shadow-pop);
    }

    .title {
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .pictures {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--size-10);
        width: 100%;
    }

    .tile {
        display: flex;
        flex-direction: column;
        gap: var(--size-5);
        min-width: 0;
        border-radius: var(--radius-row-large);
    }

    .frame {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: var(--height-cover-tile);
        border-radius: var(--radius-row-large);
        background-color: var(--color-surface);
        background-position: center;
        background-size: cover;
    }

    .tile[aria-pressed="true"] .frame {
        box-shadow: 0 0 0 var(--size-2) var(--color-accent);
    }

    /* Quiet text is too faint on the lift ground. */
    .name {
        overflow: hidden;
        padding-left: var(--size-4);
        color: var(--color-soft);
        font-size: var(--type-12);
        line-height: var(--leading-18);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    @media (hover: hover) {
        .tile:hover .name {
            color: var(--color-ink);
        }
    }
</style>
