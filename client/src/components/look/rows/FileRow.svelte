<script lang="ts">
    import type { Snippet } from "svelte";
    import Glyph from "../parts/Glyph.svelte";
    import type { GlyphName } from "../parts/GlyphName";
    import type { HTMLButtonAttributes } from "svelte/elements";

    interface Props extends HTMLButtonAttributes {
        label?: string;
        // A count or a time at the end.
        detail?: string;
        depth?: number;
        selected?: boolean;
        folder?: boolean;
        // Whether a folder shows what is in it.
        open?: boolean;
        state?: "plain" | "danger";
        // Outlines the row that an open menu belongs to.
        menuOpen?: boolean;
        // Marks the folder that a dragged row would move into.
        dropTarget?: boolean;
        // Fills the row that a dragged row would move into.
        takes?: boolean;
        // A row that is not in a tree, such as a pinned one, is a plain button.
        plain?: boolean;
        // A folder shows whether it is open, and a file keeps the room of that arrow.
        arrows?: boolean;
        // Folders and pinned items have one, notes do not.
        icon?: Snippet;
    }
    let {
        label = "Plants",
        detail = "",
        depth = 0,
        selected = false,
        folder = false,
        open = false,
        state = "plain",
        menuOpen = false,
        dropTarget = false,
        takes = false,
        plain = false,
        arrows = false,
        icon,
        class: extra,
        ...rest
    }: Props = $props();

    const id = $props.id();

    // The levels that a narrow list steps in. The styles below hold the same number.
    const LEVELS = 5;

    // A deeper row has a corner in its arrow, which says that it is still inside another one.
    let sign = $derived.by((): GlyphName | null => {
        const deep = depth > LEVELS;
        if (!folder) return deep ? "inside" : null;
        if (open) return deep ? "insideDown" : "down";
        return deep ? "insideRight" : "right";
    });
</script>

<button
    type="button"
    role={plain ? undefined : "treeitem"}
    {...rest}
    class={["file-row", state, { selected, folder, arrows, takes, "menu-open": menuOpen }, extra]}
    style:--depth={depth}
    data-drop-target={dropTarget || undefined}
    aria-label={label}
    aria-describedby={detail ? `${id}-detail` : undefined}
    aria-level={plain ? undefined : depth + 1}
    aria-selected={plain ? undefined : selected}
    aria-current={plain && selected ? "page" : undefined}
    aria-expanded={folder ? open : undefined}
>
    {#if arrows}
        <span class={["arrow", { deeper: depth > LEVELS }]} data-sign={sign}>
            {#if sign}<Glyph name={sign} color="var(--color-quiet)" />{/if}
        </span>
    {/if}
    {@render icon?.()}
    <span class="label" title={label}>{label}</span>
    {#if detail}<span class="detail" id="{id}-detail">{detail}</span>{/if}
</button>

<style>
    .file-row {
        --glyph-size: var(--size-18);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-10);
        width: 100%;
        height: var(--size-29);
        --indent: calc(
            min(var(--depth), 1) * var(--size-28) + max(var(--depth) - 1, 0) * var(--size-14)
        );
        padding: 0 var(--size-9) 0 calc(var(--size-9) + var(--lead, 0px) + var(--indent));
        border-radius: var(--radius-control);
        color: var(--color-soft);
    }

    .arrow {
        --glyph-size: var(--size-12);
        display: flex;
        flex: none;
        width: var(--size-12);
    }

    /* The corner takes free room at the left, so that all icons and names stay in line. */
    .deeper {
        --glyph-size: var(--size-16);
        justify-content: flex-end;
    }

    .deeper[data-sign="inside"] {
        opacity: var(--opacity-far);
    }

    .label {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        font-size: var(--type-13);
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .detail {
        flex: none;
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .folder {
        color: var(--color-ink);
    }

    .selected {
        background: var(--color-accent-wash);
        color: var(--color-accent);
    }

    .danger {
        color: var(--color-clay);
    }

    /* A file that Folium cannot open. */
    .file-row:global(.quiet:not(.selected)) {
        color: var(--color-quiet);
    }

    /* A hidden folder that shows for now, and what is in it. */
    .file-row:global(.veiled:not(.selected)) {
        opacity: var(--opacity-far);
    }

    /* The row for the files that a big folder does not show. */
    .file-row:global(.more) {
        color: var(--color-accent);
    }

    @media (hover: hover) {
        .file-row:hover:not(.selected, :disabled) {
            background: var(--color-lift);
        }
    }

    .file-row:active:not(.selected, :disabled) {
        background: var(--color-hair);
    }

    .menu-open,
    .file-row:global([data-menu-open]),
    .file-row:global([data-drop-target]) {
        box-shadow: inset 0 0 0 var(--size-2) var(--color-accent);
    }

    .file-row.takes:not(:disabled) {
        background: var(--color-accent-wash);
        box-shadow: none;
        color: var(--color-accent);
    }

    /* The icon of a folder has its own color. */
    .file-row.takes > :global(svg) {
        color: var(--color-accent) !important;
    }

    @media (pointer: coarse) {
        .file-row {
            min-height: var(--size-touch);
        }
    }

    @container folium (max-width: 559.98px) {
        .file-row {
            --glyph-size: var(--size-22);
            gap: var(--size-14);
            /* Two lines of a name fit, also when the device makes the text larger. */
            font-size: var(--type-16);
            line-height: var(--leading-24);
            height: var(--size-50);
            height: max(var(--size-50), 2lh);
            /* No deeper than five levels. */
            --indent: calc(
                min(var(--depth), 1) * var(--size-36) + min(max(var(--depth) - 1, 0), 4) *
                    var(--size-18)
            );
            padding: 0 var(--size-18) 0 calc(var(--size-18) + var(--indent));
            border-radius: var(--radius-row-large);
            color: var(--color-ink);
        }

        /* The arrow steps each level in by itself. No deeper than five levels. */
        .file-row.arrows {
            --indent: calc(min(var(--depth), 5) * var(--size-18));
        }

        .label {
            display: -webkit-box;
            -webkit-box-orient: vertical;
            -webkit-line-clamp: 2;
            line-clamp: 2;
            overflow-wrap: anywhere;
            white-space: normal;
            font-size: var(--type-16);
            line-height: var(--leading-24);
        }

        .detail {
            font-size: var(--type-14);
        }

        .file-row.selected,
        .file-row:global(.more) {
            color: var(--color-accent);
        }

        .file-row.danger {
            color: var(--color-clay);
        }

        .file-row:global(.quiet:not(.selected)) {
            color: var(--color-quiet);
        }
    }
</style>
