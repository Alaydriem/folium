<script lang="ts">
    import type { FolderHit } from "../../js/bindings";
    import { TypedMarks } from "../../js/app/search/TypedMarks";
    import type { TextPart } from "../look/groups/TextPart";
    import Glyph from "../look/parts/Glyph.svelte";
    import { HitText } from "./HitText";

    // One folder of the window "Move to...".
    interface Props {
        id: string;
        folder: FolderHit;
        // The words that the list is for.
        asked: string;
        // The name of the notebook, which a phone writes before the path.
        notebook?: string;
        selected: boolean;
        onpick: () => void;
    }
    let { id, folder, asked, notebook = "", selected, onpick }: Props = $props();

    const name = $derived(
        folder.path ? folder.path.slice(folder.path.lastIndexOf("/") + 1) : "Top of the notebook",
    );
    // Each part of a typed path is marked by itself.
    const marks = $derived(asked.replaceAll("/", " "));
    const above = $derived(HitText.folders(folder.path).join(" / "));
    const start = $derived(notebook && above ? `${notebook} / ` : notebook);
</script>

{#snippet marked(parts: TextPart[])}
    {#each parts as part, i (i)}{#if part.found}<mark>
                {part.text}
            </mark>{:else}{part.text}{/if}{/each}
{/snippet}

<button
    type="button"
    role="option"
    class="row"
    tabindex="-1"
    {id}
    aria-selected={selected}
    onclick={onpick}
>
    <span class="kind">
        <Glyph name={folder.path ? "folder" : "book"} />
    </span>
    <span class="words">
        <span class="name">{@render marked(TypedMarks.parts(name, marks))}</span>
        <span class="place">
            {#if start}<span>{start}</span>{/if}
            {#if above}<span>{@render marked(TypedMarks.parts(above, marks))}</span>{/if}
        </span>
    </span>
    <span class="files">{folder.files === 1 ? "1 file" : `${folder.files} files`}</span>
</button>

<style>
    .row {
        --glyph-size: var(--size-19);
        display: flex;
        flex: none;
        align-items: flex-start;
        gap: var(--size-13);
        width: 100%;
        min-height: var(--size-56);
        padding: var(--size-10) var(--size-13);
        border-radius: var(--radius-result);
        text-align: left;
    }

    .row:active {
        background: var(--color-hair);
    }

    .kind {
        display: flex;
        flex: none;
        padding-top: var(--size-1);
    }

    .words {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-2);
        min-width: 0;
    }

    .name,
    .place {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .name {
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .place,
    .files {
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .files {
        flex: none;
        font-variant-numeric: lining-nums;
    }

    mark {
        background: transparent;
        color: var(--color-accent);
    }

    /* From here on a row is one line. */
    @container folium (min-width: 560px) {
        .row {
            align-items: center;
            min-height: var(--size-46);
            padding: var(--size-8) var(--size-18);
        }

        .row[aria-selected="true"] {
            background: var(--color-accent-wash);
        }

        .row[aria-selected="true"] .kind > :global(svg) {
            color: var(--color-accent);
        }

        .words {
            flex-direction: row;
            align-items: baseline;
            gap: var(--size-15);
        }

        .name {
            flex: 0 1 auto;
        }

        .place {
            flex: 0 1000 auto;
        }
    }
</style>
