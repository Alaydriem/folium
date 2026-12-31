<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import type { NoteHeadingLine } from "../../js/app/editor/NoteHeadingLine";
    import { NoteOutline } from "../../js/app/editor/NoteOutline";
    import { NoteScrollWatch } from "../../js/app/editor/NoteScrollWatch";

    interface Props {
        outline: NoteOutline;
        // The part that scrolls, with the insets of the page on its first child.
        scroller: HTMLElement;
        // The lines of the note at two heights of the window.
        lines: (top: number, bottom: number) => [number, number] | null;
        onheading: (heading: NoteHeadingLine) => void;
        // False while the note is beside the one in use, which then has the keys.
        active?: boolean;
    }
    let { outline, scroller, lines, onheading, active = true }: Props = $props();

    // How long the pointer rests before the list opens, and may be away before it closes.
    const REST = 120;
    // A heading that was gone to stands a little under the top edge.
    const EDGE = 8;
    // A narrower pane or a smaller inset has no room for the marks.
    const PANE = 560;
    const INSET = 40;
    // The longest dash, and what stays free between it and what is beside the note.
    const DASH = 26;
    const GAP = 12;
    // How far the marks stand from the scroll bar where the inset is wide enough.
    const FROM = 10;

    let room = $state(false);
    let bar = $state(0);
    let from = $state(FROM);
    let first = $state(0);
    let last = $state(1);
    // The line of the present heading.
    let reading = $state(0);
    let open = $state(false);
    let edge = $state<HTMLElement>();
    let root = $state<HTMLElement>();
    let button = $state<HTMLButtonElement>();
    let list = $state<HTMLElement>();
    let inside = false;
    // Set while the focus goes back to the marks, so that it does not open the list again.
    let returning = false;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    let watch: NoteScrollWatch | null = null;

    const present = $derived(outline.present(reading));
    const here = $derived(outline.shown(first, last));
    const top = $derived(Math.min(...outline.headings.map(({ level }) => level)));

    function measure(): void {
        // The layout of a phone hides the marks.
        if (!edge || getComputedStyle(edge).display === "none") return close();
        const page = scroller.firstElementChild;
        const inset = page ? parseFloat(getComputedStyle(page).paddingRight) : 0;
        room =
            !NoteOutline.fits(scroller.clientHeight, scroller.scrollHeight) &&
            scroller.clientWidth >= PANE &&
            inset >= INSET;
        if (!room) return close();
        from = Math.min(FROM, inset - DASH - GAP);
        bar = Math.max(0, scroller.offsetWidth - scroller.clientWidth);
        const box = scroller.getBoundingClientRect();
        const found = lines(box.top + EDGE, box.bottom - 1);
        if (!found) return;
        [first, last] = found;
        const { scrollTop, clientHeight, scrollHeight } = scroller;
        reading = NoteOutline.reading(found, scrollTop, clientHeight, scrollHeight);
    }

    // Marks that are gone tell of no pointer that leaves them.
    function close(): void {
        clearTimeout(waiting);
        inside = false;
        open = false;
    }

    $effect(() => {
        const made = new NoteScrollWatch(scroller, measure);
        watch = made;
        return () => made.destroy();
    });

    $effect(() => {
        void outline;
        untrack(() => watch?.soon());
    });

    onDestroy(() => clearTimeout(waiting));

    function later(show: boolean): void {
        clearTimeout(waiting);
        waiting = setTimeout(() => (open = show), REST);
    }

    function enter(): void {
        inside = true;
        later(true);
    }

    function leave(): void {
        inside = false;
        later(false);
    }

    function focused(): void {
        if (returning) return;
        clearTimeout(waiting);
        open = true;
    }

    function blurred(event: FocusEvent): void {
        if (!inside && !root?.contains(event.relatedTarget as Node | null)) open = false;
    }

    // A list that the pointer opened has no focus, so the key is taken on its way down.
    function escape(event: KeyboardEvent): void {
        if (event.key !== "Escape" || !active || !open || !outline.headings.length) return;
        event.preventDefault();
        event.stopPropagation();
        const held = root?.contains(document.activeElement);
        clearTimeout(waiting);
        open = false;
        if (!held) return;
        returning = true;
        button?.focus();
        returning = false;
    }

    async function key(event: KeyboardEvent): Promise<void> {
        const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        open = true;
        await tick();
        const entries = [...(list?.querySelectorAll("button") ?? [])];
        const at = entries.indexOf(document.activeElement as HTMLButtonElement);
        // From the marks, the first step goes to the heading of the present place.
        const to = at < 0 ? Math.max(0, present) : (at + step + entries.length) % entries.length;
        entries[to]?.focus();
    }

    // The marks lie over the page, so the wheel on them is passed on to the note.
    function wheel(event: WheelEvent): void {
        scroller.scrollBy?.(0, event.deltaY);
    }
</script>

{#snippet dashes()}
    {#each outline.marks as mark, at (at)}
        <span class="slot">
            <span class={["dash", { main: mark.level === 1, heading: mark.level, here: here[at] }]}
            ></span>
        </span>
    {/each}
{/snippet}

<svelte:window onkeydowncapture={escape} />

<div class="length-edge" style:--bar="{bar}px" style:--from="{from}px" bind:this={edge}>
    {#if room}
        <div
            class="length-marks"
            role="presentation"
            bind:this={root}
            onpointerenter={enter}
            onpointerleave={leave}
            onfocusout={blurred}
            onkeydown={key}
        >
            {#if open && outline.headings.length}
                <div class="reach">
                    <div class="list" role="menu" aria-label="Headings" bind:this={list}>
                        {#each outline.headings as heading, at (at)}
                            <button
                                type="button"
                                role="menuitem"
                                tabindex="-1"
                                class={{ present: at === present, top: heading.level === top }}
                                aria-current={at === present ? "location" : undefined}
                                data-step={heading.level - top}
                                style:--step={heading.level - top}
                                onclick={() => onheading(heading)}
                            >
                                {heading.label}
                            </button>
                        {/each}
                    </div>
                </div>
            {/if}
            {#if outline.headings.length}
                <button
                    type="button"
                    class="marks"
                    bind:this={button}
                    aria-label="Headings of this note"
                    aria-haspopup="menu"
                    aria-expanded={open}
                    onfocus={focused}
                    onclick={focused}
                    onwheel={wheel}
                >
                    {@render dashes()}
                </button>
            {:else}
                <div class="marks" aria-hidden="true" onwheel={wheel}>{@render dashes()}</div>
            {/if}
        </div>
    {/if}
</div>

<style>
    .length-edge {
        position: absolute;
        top: 0;
        bottom: 0;
        right: calc(var(--bar) + var(--from));
        z-index: var(--layer-handle);
        display: flex;
        align-items: center;
        pointer-events: none;
    }

    .length-marks {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        height: 100%;
    }

    .marks,
    .reach {
        pointer-events: auto;
    }

    .marks {
        display: flex;
        flex: none;
        flex-direction: column;
        align-items: flex-end;
        width: var(--size-26);
        max-height: calc(100% - var(--size-48));
        border-radius: var(--radius-line);
    }

    /* In a low pane the dashes move closer together. */
    .slot {
        display: flex;
        flex: 0 1 var(--size-11);
        align-items: center;
        min-height: 0;
    }

    .dash {
        width: var(--size-10);
        height: var(--size-2);
        border-radius: var(--radius-line);
        background: var(--color-hair);
    }

    .heading {
        width: var(--size-18);
        background: var(--color-quiet);
    }

    .main {
        width: var(--size-26);
    }

    .dash.here {
        background: var(--color-accent);
    }

    /* Reaches to the marks, so that the pointer does not leave on its way to the list. */
    .reach {
        display: flex;
        max-height: calc(100% - var(--size-32));
        padding-right: var(--size-14);
    }

    .list {
        display: flex;
        flex-direction: column;
        min-width: var(--width-tab);
        max-width: var(--width-pop);
        padding: var(--size-8);
        overflow-y: auto;
        scrollbar-width: thin;
        border-radius: var(--radius-card);
        background: var(--color-lift);
        box-shadow: var(--shadow-pop);
    }

    .list button {
        flex: none;
        overflow: hidden;
        padding: var(--size-7) var(--size-12);
        padding-left: calc(var(--size-12) + var(--step) * var(--size-16));
        border-radius: var(--radius-row);
        color: var(--color-soft);
        font-size: var(--type-14);
        line-height: var(--leading-20);
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .list button.top {
        color: var(--color-ink);
        font-weight: 700;
    }

    .list button:hover,
    .list button.present {
        background: var(--color-hair);
    }

    .list button.present {
        color: var(--color-accent);
    }

    @container folium (max-width: 559.98px) {
        .length-edge {
            display: none;
        }
    }
</style>
