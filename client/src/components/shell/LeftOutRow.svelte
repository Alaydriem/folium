<script lang="ts">
    import type { HTMLAttributes } from "svelte/elements";
    import PillButton from "../look/parts/PillButton.svelte";

    interface Props extends HTMLAttributes<HTMLDivElement> {
        // The files that Folium cannot open, or the hidden folders, of one folder.
        kind: "file" | "folder";
        count: number;
        shown: boolean;
        depth: number;
        // The list keeps the room of the arrow and of the icon, as its files do.
        arrows?: boolean;
        ontoggle: () => void;
    }
    let { kind, count, shown, depth, arrows = false, ontoggle, ...rest }: Props = $props();

    const things = $derived(`${count} ${kind}${count === 1 ? "" : "s"}`);
    const words = $derived.by(() => {
        if (kind === "folder") return shown ? things.replace(" ", " hidden ") : `${things} hidden`;
        return shown ? things.replace(" ", " other ") : `${things} not shown`;
    });
</script>

<div {...rest} class={["left-out", { arrows }]} style:--depth={depth} role="presentation">
    <span>{words}</span>
    <PillButton
        kind="quiet"
        label={shown ? "Hide" : "Show"}
        aria-label="{shown ? 'Hide' : 'Show'} {things}"
        onclick={ontoggle}
    />
</div>

<style>
    /* As high as a row of a file, since the list counts its places in rows. */
    .left-out {
        --indent: calc(
            min(var(--depth), 1) * var(--size-28) + max(var(--depth) - 1, 0) * var(--size-14)
        );
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-4);
        width: 100%;
        height: var(--size-29);
        padding: 0 var(--size-9) 0 calc(var(--size-9) + var(--lead, 0px) + var(--indent));
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
        white-space: nowrap;
    }

    .left-out > :global(.pill) {
        min-width: var(--size-touch);
        height: var(--size-24);
        padding: 0 var(--size-8);
        background: none;
        color: var(--color-accent);
        font-size: var(--type-12);
        font-weight: 400;
    }

    @media (pointer: coarse) {
        .left-out {
            min-height: var(--size-touch);
        }
    }

    @container folium (max-width: 559.98px) {
        .left-out {
            --indent: calc(
                min(var(--depth), 1) * var(--size-36) + min(max(var(--depth) - 1, 0), 4) *
                    var(--size-18)
            );
            height: var(--size-50);
            /* The height of a file row follows the size of the text of its name. */
            height: max(var(--size-50), calc(2 * var(--leading-24)));
            padding: 0 var(--size-18) 0 calc(var(--size-18) + var(--indent));
            font-size: var(--type-14);
        }

        /* The room of the arrow, the icon and the gaps beside them. */
        .left-out.arrows {
            --indent: calc(min(var(--depth), 5) * var(--size-18));
            padding-left: calc(
                var(--size-18) + var(--indent) + var(--size-12) + var(--size-14) + var(--size-22) +
                    var(--size-8)
            );
        }

        .left-out > :global(.pill) {
            height: var(--size-touch);
            font-size: var(--type-14);
        }
    }
</style>
