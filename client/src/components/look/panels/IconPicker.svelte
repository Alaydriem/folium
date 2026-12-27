<script lang="ts">
    import { onMount, untrack } from "svelte";
    import type { LookColor } from "../../../js/bindings/LookColor";
    import { FocusTrap } from "../../../js/app/overlay/FocusTrap";
    import { Modal } from "../../../js/app/overlay/Modal";
    import Glyph from "../parts/Glyph.svelte";
    import type { GlyphName } from "../parts/GlyphName";
    import SectionLabel from "../rows/SectionLabel.svelte";
    import { IconChoices } from "./IconChoices";

    interface Props {
        // The name of the folder.
        title?: string;
        icon?: GlyphName;
        // Null for a folder that has no color.
        color?: LookColor | null;
        // The icons to offer.
        icons?: GlyphName[];
        onicon?: (icon: GlyphName) => void;
        oncolor?: (color: LookColor) => void;
        onclose?: () => void;
    }
    let {
        title = "",
        icon = "folder",
        color = "Leaf",
        icons = IconChoices.icons,
        onicon,
        oncolor,
        onclose,
    }: Props = $props();

    const tone = $derived(color ? IconChoices.colors[color] : "var(--color-soft)");
    const colors = Object.keys(IconChoices.colors) as LookColor[];
    let card: HTMLDivElement;

    onMount(() => {
        if (!untrack(() => onclose)) return;
        const first =
            card.querySelector<HTMLElement>('[aria-pressed="true"]') ??
            card.querySelector<HTMLElement>(FocusTrap.FOCUSABLE) ??
            card;
        const modal = new Modal(card, first, () => onclose?.());
        return () => modal.destroy();
    });
</script>

<div class="icon-picker" role="dialog" aria-label={title} tabindex="-1" bind:this={card}>
    <div class="head">
        <Glyph name={icon} color={tone} />
        <span class="title">{title}</span>
    </div>
    <div class="icons" role="group" aria-label="Icon">
        {#each icons as name (name)}
            <button
                type="button"
                class="icon"
                aria-pressed={name === icon}
                aria-label={name}
                onclick={() => onicon?.(name)}
            >
                <Glyph {name} color={name === icon ? tone : "var(--color-soft)"} />
            </button>
        {/each}
    </div>
    <SectionLabel text="Color" />
    <div class="colors" role="group" aria-label="Color">
        {#each colors as name (name)}
            <button
                type="button"
                class="swatch"
                aria-pressed={name === color}
                aria-label={name}
                onclick={() => oncolor?.(name)}
            >
                <span style:background={IconChoices.colors[name]}></span>
            </button>
        {/each}
    </div>
</div>

<style>
    .icon-picker {
        --glyph-size: var(--size-18);
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-12);
        width: var(--width-icons);
        max-width: 100%;
        max-height: 100%;
        padding: var(--size-16);
        overflow-y: auto;
        border-radius: var(--radius-card);
        background: var(--color-lift);
        box-shadow: var(--shadow-pop);
    }

    .head {
        display: flex;
        align-items: center;
        gap: var(--size-10);
        width: 100%;
    }

    .title {
        min-width: 0;
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .icons {
        --glyph-size: var(--size-20);
        display: flex;
        flex-wrap: wrap;
        gap: var(--size-4);
        width: 100%;
    }

    .colors {
        display: flex;
        flex-wrap: wrap;
        gap: var(--size-10);
        width: 100%;
    }

    .icon,
    .swatch {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        border-radius: var(--radius-round);
    }

    .icon {
        width: var(--size-40);
        height: var(--size-40);
    }

    .swatch {
        width: var(--size-36);
        height: var(--size-36);
    }

    .swatch span {
        width: var(--size-22);
        height: var(--size-22);
        border-radius: var(--radius-round);
    }

    .icon[aria-pressed="true"],
    .swatch[aria-pressed="true"] {
        background: var(--color-hair);
    }

    @media (hover: hover) {
        .icon:hover,
        .swatch:hover {
            background: var(--color-hair);
        }
    }

    .icon:active,
    .swatch:active {
        background: var(--color-press);
    }

    @media (pointer: coarse) {
        .icon,
        .swatch {
            width: var(--size-touch);
            height: var(--size-touch);
        }
    }
</style>
