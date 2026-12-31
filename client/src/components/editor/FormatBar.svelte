<script lang="ts">
    import { tick, untrack } from "svelte";
    import type { Box } from "../../js/app/editor/Box";
    import { FormatBarPlace } from "../../js/app/editor/FormatBarPlace";
    import type { FormatBarState } from "../../js/app/editor/FormatBarState";
    import FormatTools from "../look/panels/FormatTools.svelte";

    interface Props {
        format: FormatBarState;
        // What the bar is placed in, and what the note scrolls in.
        body: HTMLElement;
        scroller?: HTMLElement;
        mac?: boolean;
    }
    let { format, body, scroller, mac = false }: Props = $props();

    // The height of the longest menu with the rows of a touch screen, and its space.
    const MENU = 340;

    const view = $derived(format.view);
    // The bar above the keyboard of a phone stays for code, and this one does not.
    const shown = $derived($view.shown && !$view.code);
    let bar = $state<HTMLElement>();
    let at = $state<{ top: number; left: number } | null>(null);
    let up = $state(false);

    $effect(() => {
        // Read, so that the bar is placed again for each selection.
        void $view;
        if (!shown) at = null;
        else void place();
    });

    $effect(() => {
        if (bar) return format.bar(bar);
    });

    $effect(() => {
        if (!shown || !scroller) return;
        const from = scroller;
        const moved = () => void place();
        // A wide table scrolls by itself inside the note.
        from.addEventListener("scroll", moved, { passive: true, capture: true });
        return () => from.removeEventListener("scroll", moved, { capture: true });
    });

    async function place(): Promise<void> {
        await tick();
        if (!bar || !untrack(() => shown)) return;
        const selection = chosen();
        const room = (scroller ?? body).getBoundingClientRect();
        const { width, height } = bar.getBoundingClientRect();
        const size = { width, height };
        const found = FormatBarPlace.at(
            selection,
            size,
            room,
            untrack(() => $view.touch),
        );
        const base = body.getBoundingClientRect();
        if (found) up = FormatBarPlace.up(found.top, size, selection, room, MENU);
        at = found && { top: found.top - base.top, left: found.left - base.left };
    }

    // The place of the selected words. Lines that are not drawn still have a height.
    function chosen(): Box {
        if ($view.cell) return $view.cell.field.place;
        const { editor } = format;
        const { from, to } = editor.state.selection.main;
        const line = (position: number, side: 1 | -1): Box => {
            const drawn = editor.coordsAtPos(position, side);
            if (drawn) return drawn;
            const { top, bottom } = editor.lineBlockAt(position);
            const text = editor.contentDOM.getBoundingClientRect();
            const base = editor.documentTop;
            return { top: base + top, bottom: base + bottom, left: text.left, right: text.right };
        };
        const start = line(from, 1);
        const end = line(to, -1);
        const text = editor.contentDOM.getBoundingClientRect();
        const wide = end.top >= start.bottom;
        return {
            top: start.top,
            bottom: Math.max(start.bottom, end.bottom),
            left: wide ? text.left : start.left,
            right: wide ? text.right : end.right,
        };
    }
</script>

{#if shown}
    <!-- A press on the rim beside the tools leaves the focus in the text too. -->
    <div
        class={["format-bar", { out: !at }]}
        role="presentation"
        bind:this={bar}
        onpointerdown={(event) => event.preventDefault()}
        onmousedown={(event) => event.preventDefault()}
        style:top="{at?.top ?? 0}px"
        style:left="{at?.left ?? 0}px"
    >
        <FormatTools
            view={format.editor}
            state={$view.state}
            cell={$view.cell}
            menu={format.menu}
            {up}
            {mac}
        />
    </div>
{/if}

<style>
    .format-bar {
        position: absolute;
        z-index: var(--layer-menu);
        width: max-content;
        padding: var(--size-4);
        border-radius: var(--radius-round);
        background: var(--color-lift);
        /* A wide shadow would darken the selected words. */
        box-shadow: var(--shadow-near);
    }

    .out {
        visibility: hidden;
    }
</style>
