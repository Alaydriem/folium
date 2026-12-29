<script lang="ts">
    // A handle at the edge of a long list, which shows while it scrolls and can be dragged.
    interface Props {
        scroller: HTMLElement | null;
        // The height in px of what lies over the top of the list.
        top?: number;
    }
    let { scroller, top = 0 }: Props = $props();

    // A shorter list is soon scrolled by hand.
    const SCREENS = 3;
    const STAYS_MS = 1500;

    let shows = $state(false);
    // How far down the list is, from 0 to 1.
    let at = $state(0);
    // The height of the part that the handle moves in.
    let room = $state(0);
    let size = $state(0);
    let track = $state<HTMLDivElement>();
    // How far below the upper edge of the handle it was taken.
    let grab: number | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function far(): number {
        return scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
    }

    function wait(): void {
        clearTimeout(timer);
        if (grab === null) timer = setTimeout(() => (shows = false), STAYS_MS);
    }

    function scrolled(): void {
        if (!scroller) return;
        const long = scroller.scrollHeight > SCREENS * scroller.clientHeight;
        shows = long;
        if (!long) {
            // The handle that was held is gone, so it hears of no lift of the finger.
            grab = null;
            return;
        }
        at = Math.min(1, Math.max(0, scroller.scrollTop / far()));
        wait();
    }

    $effect(() => {
        const list = scroller;
        if (!list) return;
        list.addEventListener("scroll", scrolled, { passive: true });
        return () => {
            list.removeEventListener("scroll", scrolled);
            clearTimeout(timer);
        };
    });

    function down(event: PointerEvent): void {
        const handle = event.currentTarget as HTMLElement;
        event.preventDefault();
        handle.setPointerCapture?.(event.pointerId);
        grab = event.clientY - handle.getBoundingClientRect().top;
        clearTimeout(timer);
    }

    function move(event: PointerEvent): void {
        if (grab === null || !scroller || !track) return;
        const from = track.getBoundingClientRect().top;
        // A track with no height yet still leads to both ends.
        const way = Math.max(1, room - size);
        at = Math.min(1, Math.max(0, (event.clientY - grab - from) / way));
        scroller.scrollTop = at * far();
    }

    function up(): void {
        if (grab === null) return;
        grab = null;
        wait();
    }
</script>

<div class="track" style:top="{top}px" bind:this={track} bind:clientHeight={room}>
    {#if shows}
        <div
            class="handle"
            role="scrollbar"
            tabindex="-1"
            aria-label="Scroll"
            aria-orientation="vertical"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={Math.round(at * 100)}
            aria-controls={scroller?.id}
            style:top="{at * Math.max(0, room - size)}px"
            bind:offsetHeight={size}
            onpointerdown={down}
            onpointermove={move}
            onpointerup={up}
            onpointercancel={up}
        >
            <span class="bar"></span>
        </div>
    {/if}
</div>

<style>
    /* The track takes no touch: the rows below it stay in reach. */
    .track {
        position: absolute;
        right: 0;
        bottom: 0;
        width: var(--size-touch);
        pointer-events: none;
    }

    .handle {
        position: absolute;
        right: 0;
        display: flex;
        justify-content: flex-end;
        width: var(--size-touch);
        height: var(--size-66);
        padding-right: var(--size-5);
        pointer-events: auto;
        touch-action: none;
    }

    .bar {
        width: var(--size-5);
        height: 100%;
        border-radius: var(--size-5);
        background: var(--color-quiet);
    }
</style>
