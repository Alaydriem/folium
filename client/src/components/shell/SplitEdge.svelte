<script lang="ts">
    import { SplitRoom } from "./SplitRoom";

    interface Props {
        // The part of the left side, as it shows.
        share: number;
        // The width of the page area in pixels.
        room: number;
        // Called while the line moves, and with `done` when it is let go.
        onshare: (share: number, done: boolean) => void;
        // On while the pointer holds the line.
        moving?: boolean;
    }
    let { share, room, onshare, moving = $bindable(false) }: Props = $props();

    let grip: { at: number; from: number } | null = null;

    function wanted(event: PointerEvent, from: { at: number; from: number }): number {
        const sides = room - SplitRoom.GAP;
        const moved = sides > 0 ? (event.clientX - from.at) / sides : 0;
        return SplitRoom.share(from.from + moved, room);
    }

    function take(event: PointerEvent): void {
        if (event.button !== 0) return;
        event.preventDefault();
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
        grip = { at: event.clientX, from: share };
        moving = true;
    }

    function letGo(event: PointerEvent): void {
        if (!grip) return;
        onshare(wanted(event, grip), true);
        grip = null;
        moving = false;
    }

    function keys(event: KeyboardEvent): void {
        const step = { ArrowLeft: -SplitRoom.STEP, ArrowRight: SplitRoom.STEP }[event.key];
        if (!step) return;
        event.preventDefault();
        onshare(SplitRoom.share(share + step, room), true);
    }

    // The line can go away while it is held.
    $effect(() => () => {
        moving = false;
    });
</script>

<!-- A separator that has a value is a control: the arrow keys move it. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
    class={["edge", { moving }]}
    role="separator"
    aria-label="Width of the two sides"
    aria-orientation="vertical"
    aria-valuenow={Math.round(share * 100)}
    aria-valuemin={Math.round(SplitRoom.share(0, room) * 100)}
    aria-valuemax={Math.round(SplitRoom.share(1, room) * 100)}
    tabindex="0"
    onpointerdown={take}
    onpointermove={(event) => grip && onshare(wanted(event, grip), false)}
    onpointerup={letGo}
    onpointercancel={letGo}
    ondblclick={() => onshare(SplitRoom.EQUAL, true)}
    onkeydown={keys}
></div>

<style>
    .edge {
        position: absolute;
        top: 0;
        bottom: 0;
        left: calc((100% - var(--split-gap)) * var(--split-share));
        width: var(--split-gap);
        cursor: col-resize;
        touch-action: none;
    }

    .edge::after {
        content: "";
        position: absolute;
        inset: var(--size-24) auto var(--size-24) var(--size-3);
        width: var(--size-2);
        border-radius: var(--radius-line);
        background: var(--color-hair);
    }

    .edge:hover::after,
    .edge:focus-visible::after,
    .edge.moving::after {
        background: var(--color-accent);
    }

    .edge:focus-visible {
        outline: none;
    }

    /* A finger needs more than the gap. The place lies over the two sides and draws nothing. */
    @media (pointer: coarse) {
        .edge {
            z-index: var(--layer-handle);
        }

        .edge::before {
            content: "";
            position: absolute;
            inset: 0 calc((var(--split-gap) - var(--size-24)) / 2);
        }
    }
</style>
