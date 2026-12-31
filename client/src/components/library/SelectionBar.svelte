<script lang="ts">
    import Glyph from "../look/parts/Glyph.svelte";

    interface Props {
        count: number;
        label?: string;
        // The sets among the picked cards, and their files.
        sets?: number;
        files?: number;
        // Why the picked files cannot move. Empty when they can.
        blocked?: string;
        // False while its tab is not in use, so that no message moves for it.
        shown?: boolean;
        // For a narrow place in a wide window, such as the sidebar.
        compact?: boolean;
        onall?: () => void;
        onmove: (event: MouseEvent) => void;
        ondelete: () => void;
        onclose: () => void;
    }
    let {
        count,
        label = "Selected artifacts",
        sets = 0,
        files = 0,
        blocked = "",
        shown = true,
        compact = false,
        onall,
        onmove,
        ondelete,
        onclose,
    }: Props = $props();

    const setWords = $derived(
        `${sets} ${sets === 1 ? "set" : "sets"}, ${files} ${files === 1 ? "file" : "files"}`,
    );
</script>

<div
    class={["selection", { compact }]}
    data-bar={shown ? "selection" : undefined}
    role="toolbar"
    aria-label={label}
>
    <div class="counts" role="status">
        <span class="count">{count} selected</span>
        {#if sets > 0}<span class="sets">{setWords}</span>{/if}
        {#if blocked}<span class="sets" id="move-blocked">{blocked}</span>{/if}
    </div>
    <div class="acts">
        {#if onall}
            <button type="button" class="all" onclick={onall}>
                <span class="icon"><Glyph name="task" color="currentColor" /></span>
                <span>Select all</span>
            </button>
        {/if}
        <button
            type="button"
            class="move"
            aria-haspopup="dialog"
            aria-describedby={blocked ? "move-blocked" : undefined}
            disabled={count === 0 || blocked !== ""}
            onclick={onmove}
        >
            <Glyph name="folder" color="currentColor" />
            <span>Move</span>
        </button>
        <button type="button" class="delete" disabled={count === 0} onclick={ondelete}>
            <Glyph name="trash" color="currentColor" />
            <span>Delete</span>
        </button>
        <button type="button" class="close" aria-label="Close" onclick={onclose}>
            <Glyph name="close" color="currentColor" />
            <span class="word">Close</span>
        </button>
    </div>
</div>

<style>
    .selection {
        --glyph-size: var(--size-16);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-6);
        height: var(--size-48);
        /* As high as the row whose place it takes, so the cards stay where they are. */
        margin-block: calc((var(--size-34) - var(--size-48)) / 2);
        padding: 0 var(--size-6) 0 var(--size-20);
        border-radius: var(--radius-round);
        background: var(--color-lift);
        color: var(--color-ink);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .counts {
        display: flex;
        flex: 1;
        align-items: baseline;
        gap: var(--size-14);
        min-width: 0;
        white-space: nowrap;
    }

    .count {
        color: var(--color-accent);
        font-weight: 700;
    }

    .sets {
        overflow: hidden;
        color: var(--color-soft);
        text-overflow: ellipsis;
    }

    /* Only a phone makes a box of the buttons. */
    .acts {
        display: contents;
    }

    button {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        gap: var(--size-8);
        height: var(--size-36);
        padding: 0 var(--size-18);
        border-radius: var(--radius-round);
        font-weight: 700;
    }

    .move,
    .delete {
        background: var(--color-hair);
    }

    .delete {
        color: var(--color-clay);
    }

    .close {
        width: var(--size-36);
        padding: 0;
    }

    .icon,
    .word {
        display: none;
    }

    button :global(svg) {
        color: inherit;
    }

    @media (hover: hover) {
        .all:hover,
        .close:hover {
            background: var(--color-hair);
        }

        .move:hover,
        .delete:hover {
            background: var(--color-press);
        }
    }

    button:disabled {
        color: var(--color-quiet);
        pointer-events: none;
    }

    button:active {
        background: var(--color-press);
    }

    @media (pointer: coarse) {
        button {
            min-height: var(--size-touch);
        }
    }

    /* The words say enough where there is no room for the icons too. */
    .compact {
        gap: var(--size-2);
        height: var(--size-38);
        margin-block: 0;
        padding: 0 var(--size-4) 0 var(--size-12);
        font-size: var(--type-12);
    }

    .compact button {
        height: var(--size-30);
        padding: 0 var(--size-4);
        background: transparent;
    }

    .compact .count {
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .compact .close {
        width: var(--size-24);
        padding: 0;
    }

    .compact :is(.move, .delete) > :global(svg) {
        display: none;
    }

    @media (pointer: coarse) {
        .compact {
            height: auto;
        }
    }

    /* A phone has the bar at the bottom, over the cards, with a word under each icon. */
    @container folium (max-width: 559.98px) {
        .selection {
            --glyph-size: var(--size-21);
            position: absolute;
            right: var(--size-18);
            bottom: max(var(--size-24), var(--inset-bottom));
            left: var(--size-18);
            z-index: var(--layer-handle);
            flex-wrap: wrap;
            gap: 0;
            height: auto;
            margin: 0;
            padding: var(--size-8);
            border-radius: var(--radius-dock);
            box-shadow: var(--shadow-dock);
        }

        /* The least width of the count grows with the text. Where it and the buttons do not
           fit in one line, the buttons go under it. */
        .counts {
            flex: 1 0 5em;
            flex-direction: column;
            gap: 0;
            padding-left: var(--size-10);
        }

        .acts {
            display: flex;
            max-width: 100%;
            margin-left: auto;
        }

        .sets {
            max-width: 100%;
        }

        button {
            flex: 0 1 auto;
            flex-direction: column;
            gap: var(--size-2);
            min-width: 0;
            height: auto;
            min-height: var(--size-48);
            padding: 0 var(--size-8);
            font-size: var(--type-12);
            line-height: var(--leading-18);
            font-weight: 400;
        }

        button > span:last-child {
            max-width: 100%;
            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
        }

        .move,
        .delete {
            background: transparent;
        }

        .close {
            width: auto;
            padding: 0 var(--size-8);
        }

        .icon {
            display: flex;
        }

        .word {
            display: inline;
        }
    }
</style>
