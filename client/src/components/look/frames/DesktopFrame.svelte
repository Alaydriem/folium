<script lang="ts">
    import type { Snippet } from "svelte";
    import { SideWidth } from "../../shell/SideWidth";

    interface Props {
        // Off on an upright tablet, and while the panel is closed.
        showSide?: boolean;
        // The panel lies over the page, as in a narrow window. A press beside it closes it.
        over?: boolean;
        onscrim?: () => void;
        // A row of the panel is dragged, and the page beside the panel can take it.
        dragging?: boolean;
        // The width of the panel in pixels.
        sideWidth?: number;
        // Called while the edge moves, and with `done` when it is let go.
        onwidth?: (width: number, done: boolean) => void;
        side?: Snippet;
        tabs?: Snippet;
        // A line over the page, such as a warning.
        notice?: Snippet;
        // The page in the pane.
        children?: Snippet;
    }
    let {
        showSide = true,
        over = false,
        onscrim,
        dragging = false,
        sideWidth = SideWidth.USUAL,
        onwidth,
        side,
        tabs,
        notice,
        children,
    }: Props = $props();

    let room = $state(0);
    const shown = $derived(SideWidth.fit(sideWidth, room));
    let grip: { at: number; from: number } | null = $state(null);

    function wanted(event: PointerEvent): number {
        return SideWidth.fit((grip?.from ?? shown) + event.clientX - (grip?.at ?? 0), room);
    }

    function take(event: PointerEvent): void {
        if (event.button !== 0) return;
        event.preventDefault();
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
        grip = { at: event.clientX, from: shown };
    }

    function letGo(event: PointerEvent): void {
        if (!grip) return;
        onwidth?.(wanted(event), true);
        grip = null;
    }

    function keys(event: KeyboardEvent): void {
        const step = { ArrowLeft: -SideWidth.STEP, ArrowRight: SideWidth.STEP }[event.key];
        if (!step) return;
        event.preventDefault();
        onwidth?.(SideWidth.fit(shown + step, room), true);
    }
</script>

<div
    class={["desktop", { over, bare: !showSide, moving: grip }]}
    style:--width-side="{shown}px"
    bind:clientWidth={room}
>
    {#if showSide && side}
        <div class="side">
            {@render side()}
            <!-- A separator that has a value is a control: the arrow keys move it. -->
            <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
            <div
                class="edge"
                role="separator"
                aria-label="Width of the sidebar"
                aria-orientation="vertical"
                aria-valuenow={shown}
                aria-valuemin={SideWidth.LEAST}
                aria-valuemax={SideWidth.MOST}
                tabindex="0"
                onpointerdown={take}
                onpointermove={(event) => grip && onwidth?.(wanted(event), false)}
                onpointerup={letGo}
                onpointercancel={letGo}
                ondblclick={() => onwidth?.(SideWidth.USUAL, true)}
                onkeydown={keys}
            ></div>
        </div>
        {#if over && !dragging}<div class="scrim" role="presentation" onclick={onscrim}></div>{/if}
    {/if}
    <div class="column">
        {#if tabs}<div class="tabs">{@render tabs()}</div>{/if}
        {@render notice?.()}
        <main class="pane main">{@render children?.()}</main>
    </div>
</div>

<style>
    .desktop {
        position: relative;
        display: flex;
        width: 100%;
        height: 100%;
        min-height: 0;
        overflow: hidden;
        background: var(--color-base);
    }

    .side {
        position: relative;
        display: flex;
        flex: none;
        min-height: 0;
    }

    .edge {
        position: absolute;
        inset: 0 calc(-1 * var(--size-4)) 0 auto;
        z-index: 1;
        width: var(--size-8);
        cursor: col-resize;
        touch-action: none;
    }

    .edge::after {
        content: "";
        position: absolute;
        inset: var(--size-24) auto var(--size-24) var(--size-3);
        width: var(--size-2);
        border-radius: var(--radius-line);
        background: transparent;
    }

    .edge:hover::after,
    .edge:focus-visible::after,
    .moving .edge::after {
        background: var(--color-accent);
    }

    .edge:focus-visible {
        outline: none;
    }

    /* A frame of an artifact would take the pointer away from the edge. */
    .moving {
        cursor: col-resize;
        user-select: none;
    }

    .moving :global(iframe) {
        pointer-events: none;
    }

    .over .side {
        position: absolute;
        inset: 0 auto 0 0;
        z-index: 2;
        box-shadow: var(--shadow-pop);
    }

    .scrim {
        position: absolute;
        inset: 0;
        z-index: 1;
        background: var(--color-scrim-look);
    }

    .column {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
        height: 100%;
        padding: 0 var(--size-12) var(--size-12) 0;
    }

    .bare .column,
    .over .column {
        padding-left: var(--size-12);
    }

    .tabs {
        flex: none;
        min-width: 0;
    }

    .pane {
        position: relative;
        display: flex;
        flex: 1;
        flex-direction: column;
        width: 100%;
        min-height: 0;
        overflow: hidden;
        border-radius: var(--radius-pane);
        background: var(--color-surface);
    }

    /* A window as narrow as a phone has room for the page only. */
    @container folium (max-width: 559.98px) {
        .side,
        .scrim,
        .tabs {
            display: none;
        }

        .desktop .column {
            padding: 0;
        }

        .pane {
            border-radius: 0;
        }
    }
</style>
