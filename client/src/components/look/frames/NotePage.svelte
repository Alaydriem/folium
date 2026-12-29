<script lang="ts">
    import type { Snippet } from "svelte";
    import { NoteRoom } from "./NoteRoom";
    import { NoteWidth } from "./NoteWidth";

    interface Props {
        // Off for a note with no cover, or with a cover file that is gone.
        withCover?: boolean;
        // Off when the panel is closed or the page has none.
        withRelations?: boolean;
        // Says whether the relations have room beside the note.
        onfit?: (fits: boolean) => void;
        // The part that scrolls.
        scroller?: HTMLElement;
        cover?: Snippet;
        note?: Snippet;
        relations?: Snippet;
    }
    let {
        withCover = true,
        withRelations = true,
        onfit,
        scroller = $bindable(),
        cover,
        note,
        relations,
    }: Props = $props();

    let width = $state(0);
    let height = $state(0);
    // How far the page is scrolled. The cover moves with it.
    let top = $state(0);
    const fits = $derived(NoteRoom.fits(width));
    const { value: chosen } = NoteWidth;
    // A fixed note. With less room than that, and so on a phone, it fills the room.
    const fixed = $derived($chosen.choice === "fixed");
    $effect(() => onfit?.(fits));
</script>

<div
    class={["note-page", { "with-cover": withCover }]}
    bind:clientWidth={width}
    bind:clientHeight={height}
>
    <!-- The cover lies under the part that scrolls, so that it reaches behind the scroll bar. -->
    {#if withCover && cover}
        <div class="cover" style:transform="translateY({-top}px)">{@render cover()}</div>
    {/if}
    <div class="scroll" bind:this={scroller} onscroll={() => (top = scroller?.scrollTop ?? 0)}>
        <div class={["columns", { beside: withRelations && fits && relations }]}>
            <div
                class="note"
                style:max-width={fixed ? `${$chosen.px}px` : null}
                style:margin-inline={fixed ? "auto" : null}
            >
                {@render note?.()}
            </div>
            {#if withRelations && fits && relations}
                <div class="relations" style:--room={height ? `${height}px` : undefined}>
                    {@render relations()}
                </div>
            {/if}
        </div>
    </div>
</div>

<style>
    .note-page {
        position: relative;
        overflow: hidden;
        display: flex;
        flex: 1;
        width: 100%;
        height: 100%;
        min-width: 0;
        min-height: 0;
        container: note-page / inline-size;
        background-image: var(--glow-note);
    }

    .with-cover {
        background-image: none;
    }

    .scroll {
        position: relative;
        width: 100%;
        height: 100%;
        overflow-x: hidden;
        overflow-y: auto;
    }

    .cover {
        position: absolute;
        top: 0;
        left: 0;
        display: flex;
        width: 100%;
    }

    .columns {
        --inset: var(--inset-note);
        position: relative;
        display: flex;
        justify-content: space-between;
        gap: var(--size-56);
        width: 100%;
        min-height: 100%;
        padding: var(--top-note) var(--inset) var(--size-48);
    }

    .with-cover .columns {
        padding-top: var(--top-note-cover);
    }

    .beside {
        padding-right: var(--size-40);
    }

    .note {
        display: flex;
        flex: 1;
        min-width: 0;
        flex-direction: column;
    }

    .relations {
        display: flex;
        flex: none;
        align-self: flex-start;
        /* In sight while the note scrolls, with a scroll of its own when it is higher. */
        position: sticky;
        top: var(--size-16);
        max-height: calc(var(--room, 100vh) - var(--size-32));
        margin-top: var(--size-6);
        overflow-y: auto;
        scrollbar-width: thin;
    }

    .with-cover .relations {
        margin-top: var(--size-34);
    }

    /* A pane as narrow as an upright tablet keeps less space beside the note. */
    @container note-page (max-width: 871.98px) {
        .columns {
            --inset: var(--inset-note-tablet);
        }
    }

    @container folium (max-width: 559.98px) {
        .columns {
            --inset: var(--inset-phone);
            padding-top: var(--size-12);
        }

        .with-cover .columns {
            padding-top: var(--top-note-cover-phone);
        }
    }
</style>
