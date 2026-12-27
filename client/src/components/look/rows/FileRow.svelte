<script lang="ts">
    import type { Snippet } from "svelte";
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
        // A row that is not in a tree, such as a pinned one, is a plain button.
        plain?: boolean;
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
        plain = false,
        icon,
        class: extra,
        ...rest
    }: Props = $props();

    const id = $props.id();
</script>

<button
    type="button"
    role={plain ? undefined : "treeitem"}
    {...rest}
    class={["file-row", state, { selected, folder, "menu-open": menuOpen }, extra]}
    style:--depth={depth}
    data-drop-target={dropTarget || undefined}
    aria-label={label}
    aria-describedby={detail ? `${id}-detail` : undefined}
    aria-level={plain ? undefined : depth + 1}
    aria-selected={plain ? undefined : selected}
    aria-current={plain && selected ? "page" : undefined}
    aria-expanded={folder ? open : undefined}
>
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
        padding: 0 var(--size-9) 0 calc(var(--size-9) + var(--indent));
        border-radius: var(--radius-control);
        color: var(--color-soft);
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

    @media (pointer: coarse) {
        .file-row {
            min-height: var(--size-touch);
        }
    }

    @container folium (max-width: 559.98px) {
        .file-row {
            --glyph-size: var(--size-22);
            gap: var(--size-14);
            height: var(--size-50);
            --indent: calc(
                min(var(--depth), 1) * var(--size-36) + max(var(--depth) - 1, 0) * var(--size-18)
            );
            padding: 0 var(--size-18) 0 calc(var(--size-18) + var(--indent));
            border-radius: var(--radius-row-large);
            color: var(--color-ink);
        }

        .label {
            font-size: var(--type-16);
            line-height: var(--leading-24);
        }

        .detail {
            font-size: var(--type-14);
        }

        .file-row.selected {
            color: var(--color-accent);
        }

        .file-row.danger {
            color: var(--color-clay);
        }
    }
</style>
