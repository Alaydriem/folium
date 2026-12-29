<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import type { NoteHeadingLine } from "../../js/app/editor/NoteHeadingLine";
    import { NoteOutline } from "../../js/app/editor/NoteOutline";
    import { NoteScrollWatch } from "../../js/app/editor/NoteScrollWatch";
    import BottomSheet from "../look/panels/BottomSheet.svelte";
    import { PhoneContext } from "./PhoneContext";

    interface Props {
        // Of the note, as `NoteGraphRequests.key` gives it.
        noteKey: string;
        title: string;
        outline: NoteOutline;
        // The part that scrolls.
        scroller: HTMLElement;
        // The lines of the note at two heights of the window.
        lines: (top: number, bottom: number) => [number, number] | null;
        onheading: (heading: NoteHeadingLine) => void;
    }
    let { noteKey, title, outline, scroller, lines, onheading }: Props = $props();

    // A heading that was gone to stands a little under the top edge.
    const EDGE = 8;

    const phone = PhoneContext.find()!;
    const { headings: asked } = phone;
    // The note can have a new key while this lives only through a new screen.
    const key = untrack(() => noteKey);
    const open = $derived($asked === key);
    const top = $derived(Math.min(...outline.headings.map(({ level }) => level)));
    let present = $state(-1);
    let watch: NoteScrollWatch | null = null;

    function measure(): void {
        const box = scroller.getBoundingClientRect();
        const found = lines(box.top + EDGE, box.bottom - 1);
        const { scrollTop, clientHeight, scrollHeight } = scroller;
        present = found
            ? outline.present(NoteOutline.reading(found, scrollTop, clientHeight, scrollHeight))
            : -1;
        phone.read({
            key,
            heading: outline.headings[present]?.label ?? "",
            headings: outline.headings.length > 0,
            part: NoteOutline.part(scrollTop, clientHeight, scrollHeight),
        });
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

    // The way back closes the sheet first.
    $effect(() => {
        if (open) return untrack(() => phone.over(() => phone.closeHeadings()));
    });

    onDestroy(() => phone.forget(key));

    function go(heading: NoteHeadingLine): void {
        phone.closeHeadings();
        onheading(heading);
    }
</script>

{#if open}
    <div class="sheet">
        <BottomSheet {title} onclose={() => phone.closeHeadings()}>
            <ul>
                {#each outline.headings as heading, at (at)}
                    <li>
                        <!-- svelte-ignore a11y_autofocus -->
                        <button
                            type="button"
                            class={{ present: at === present, top: heading.level === top }}
                            aria-current={at === present ? "location" : undefined}
                            autofocus={at === present}
                            style:--step={heading.level - top}
                            onclick={() => go(heading)}
                        >
                            {heading.label}
                        </button>
                    </li>
                {/each}
            </ul>
        </BottomSheet>
    </div>
{/if}

<style>
    .sheet {
        position: fixed;
        inset: 0;
        z-index: var(--layer-menu);
    }

    ul {
        display: flex;
        flex-direction: column;
        gap: var(--size-6);
        margin: 0;
        padding: 0;
        list-style: none;
    }

    button {
        width: 100%;
        min-height: var(--size-48);
        padding: var(--size-10) var(--size-10) var(--size-10)
            calc(var(--size-10) + var(--step) * var(--size-22));
        border-radius: var(--radius-row-large);
        color: var(--color-soft);
        font-size: var(--type-15);
        line-height: var(--leading-22);
        overflow-wrap: anywhere;
    }

    .top {
        color: var(--color-ink);
    }

    .present {
        background: var(--color-group);
        color: var(--color-accent);
    }

    button:active {
        background: var(--color-hair);
    }
</style>
