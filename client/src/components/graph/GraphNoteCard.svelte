<script lang="ts">
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import Dot from "../look/parts/Dot.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import type { SceneNode } from "../../js/app/graph/SceneNode";

    interface Props {
        title: string;
        // The first words of the note.
        excerpt: string;
        // How many notes are near it, for a narrow window.
        near: string;
        // The notes that link to it.
        from: SceneNode[];
        onopen: () => void;
        onpick: (path: string) => void;
        onclose: () => void;
    }
    let { title, excerpt, near, from, onopen, onpick, onclose }: Props = $props();
</script>

<section class="note-card" aria-label={title}>
    <div class="head">
        <h2>{title}</h2>
        <RoundButton aria-label="Close" onclick={onclose}>
            {#snippet icon()}<Glyph name="close" />{/snippet}
        </RoundButton>
    </div>
    <p class="near">{near}</p>
    {#if excerpt}<p class="excerpt">{excerpt}</p>{/if}
    {#if from.length > 0}
        <SectionLabel text="Linked from" />
        <ul>
            {#each from as note (note.path)}
                <li>
                    <button type="button" class="from" onclick={() => onpick(note.path)}>
                        <Dot color="var({note.color})" />
                        <span>{note.title}</span>
                    </button>
                </li>
            {/each}
        </ul>
    {/if}
    <PillButton label="Open note" onclick={onopen} />
</section>

<style>
    .note-card {
        display: flex;
        flex-direction: column;
        gap: var(--size-14);
        min-height: 0;
        padding: var(--size-22);
        overflow-y: auto;
        border-radius: var(--radius-card);
        background: var(--color-base);
        box-shadow: var(--shadow-pop);
    }

    .head {
        display: flex;
        align-items: flex-start;
        gap: var(--size-8);
    }

    h2 {
        flex: 1;
        min-width: 0;
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-19);
        font-weight: 700;
        line-height: var(--leading-29);
        overflow-wrap: anywhere;
    }

    p {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-22);
    }

    .excerpt {
        display: -webkit-box;
        flex: none;
        overflow: hidden;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 4;
        line-clamp: 4;
    }

    .near {
        display: none;
        color: var(--color-quiet);
    }

    ul {
        display: flex;
        flex-direction: column;
        gap: var(--size-4);
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .from {
        display: flex;
        align-items: center;
        gap: var(--size-10);
        width: 100%;
        border-radius: var(--radius-row);
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-22);
    }

    @media (pointer: coarse) {
        .from {
            min-height: var(--size-touch);
        }
    }

    /* A phone has no room for the words of the note; it counts the notes near it. */
    @container folium (max-width: 559.98px) {
        .near {
            display: block;
        }

        .excerpt,
        ul,
        .note-card :global(.section) {
            display: none;
        }
    }
</style>
