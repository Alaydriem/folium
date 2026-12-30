<script lang="ts">
    import type { ArtifactItem, EntryKind, SearchHit } from "../../js/bindings";
    import type { PickerPreviews } from "../../js/app/search/PickerPreviews";
    import { TypedMarks } from "../../js/app/search/TypedMarks";
    import ArtifactPicture from "../library/ArtifactPicture.svelte";
    import { InView } from "../library/InView";
    import type { TextPart } from "../look/groups/TextPart";
    import { EntryLook } from "../look/parts/EntryLook";
    import Glyph from "../look/parts/Glyph.svelte";
    import type { GlyphName } from "../look/parts/GlyphName";
    import { RelativeAge } from "../look/parts/RelativeAge";
    import { ShellContext } from "../shell/ShellContext";
    import { HitText } from "./HitText";
    import { PlainHit } from "./PlainHit";

    // One hit of the picker.
    interface Props {
        hit: SearchHit;
        // The words that the list is for.
        asked: string;
        // What taking it does, or empty where the row does not say it.
        action: string;
        item: ArtifactItem | undefined;
        previews: PickerPreviews;
        selected: boolean;
        onpick: () => void;
    }
    let { hit, asked, action, item, previews, selected, onpick }: Props = $props();

    const { looks } = ShellContext.use().looks;
    const glyphs: Record<EntryKind, GlyphName> = {
        Folder: "folder",
        Note: "note",
        Artifact: "artifact",
        Image: "image",
        Pdf: "page",
        Text: "attach",
        Other: "attach",
    };

    const folder = $derived(HitText.folders(hit.path).join(" / "));
    const dye = $derived($looks[hit.repo_id]?.folderOf(hit.path).color);
    const color = $derived.by(() => {
        if (dye) return `var(--color-${dye.toLowerCase()})`;
        return hit.kind === "Note" ? "var(--color-soft)" : "var(--color-clay)";
    });

    function sentence(): TextPart[] {
        const plain = PlainHit.of(hit);
        return HitText.parts(plain.excerpt, plain.ranges);
    }

    // Tells the pictures which row is in view.
    function pictured(path: string) {
        return InView.watch((seen) => {
            if (seen) previews.wanted(path);
            else previews.unwanted(path);
        });
    }
</script>

{#snippet marked(parts: TextPart[])}
    {#each parts as part, i (i)}{#if part.found}<mark>
                {part.text}
            </mark>{:else}{part.text}{/if}{/each}
{/snippet}

<button type="button" role="option" class="row" aria-selected={selected} onclick={onpick}>
    {#if hit.kind === "Artifact" || hit.kind === "Image"}
        <span class="thumb" {@attach pictured(hit.path)}>
            {#if item}
                <ArtifactPicture {item} />
            {:else}
                <Glyph name={glyphs[hit.kind]} {color} />
            {/if}
        </span>
    {:else}
        <span class={["kind", { boxed: hit.kind !== "Note" }]}>
            <Glyph name={glyphs[hit.kind]} {color} />
        </span>
    {/if}
    <span class="words">
        <span class="head">
            <span class="title">
                {@render marked(TypedMarks.parts(EntryLook.label(hit.title), asked))}
            </span>
            {#if hit.modified_ms}
                <span class="time">{RelativeAge.short(hit.modified_ms, new Date())}</span>
            {/if}
        </span>
        {#if folder || action}
            <span class="place">
                {#if folder}
                    <span class="folder">{@render marked(TypedMarks.parts(folder, asked))}</span>
                {/if}
                {#if action}
                    {#if folder}<span class="dot" aria-hidden="true"> · </span>{/if}
                    <span class="action">{action}</span>
                {/if}
            </span>
        {/if}
        {#if hit.group === "Text" && hit.excerpt}
            <span class="sentence">{@render marked(sentence())}</span>
        {/if}
    </span>
</button>

<style>
    .row {
        --glyph-size: var(--size-19);
        display: flex;
        flex: none;
        align-items: flex-start;
        gap: var(--size-13);
        width: 100%;
        min-height: var(--size-touch);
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
    }

    .boxed,
    .thumb {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--size-76);
        height: var(--size-48);
        overflow: hidden;
        border-radius: var(--radius-control);
        background: var(--color-lift);
    }

    .thumb {
        --picture-height: 100%;
        --preview-radius: var(--radius-control);
    }

    .thumb > :global(.picture) {
        width: 100%;
    }

    .words {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-2);
        min-width: 0;
    }

    .head {
        display: flex;
        align-items: baseline;
        gap: var(--size-10);
    }

    .title,
    .place {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .title {
        flex: 1;
        min-width: 0;
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .time,
    .place {
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .time {
        flex: none;
        font-variant-numeric: lining-nums;
    }

    .action {
        color: var(--color-soft);
    }

    .sentence {
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        overflow-wrap: anywhere;
    }

    mark {
        background: transparent;
        color: var(--color-accent);
    }

    /* From here on a row is one line. */
    @container folium (min-width: 560px) {
        .row {
            /* Room for a day with its month and year. */
            --width-picker-time: 112px;
            align-items: center;
            min-height: var(--size-48);
            padding: var(--size-8) var(--size-13);
        }

        .row[aria-selected="true"] {
            background: var(--color-accent-wash);
        }

        .kind,
        .boxed,
        .thumb {
            justify-content: center;
            width: var(--size-56);
        }

        .boxed,
        .thumb {
            height: var(--size-38);
        }

        /* Title, folder, what Enter does and the time stand in one line. */
        .words {
            display: grid;
            grid-template-columns: fit-content(55%) minmax(0, 1fr) auto var(--width-picker-time);
            align-items: baseline;
            column-gap: var(--size-10);
        }

        .head,
        .place {
            display: contents;
        }

        .title,
        .folder,
        .action,
        .time {
            grid-row: 1;
        }

        .title {
            grid-column: 1;
        }

        .folder {
            grid-column: 2;
            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
            color: var(--color-quiet);
            font-size: var(--type-12);
        }

        .dot {
            display: none;
        }

        .action {
            grid-column: 3;
            font-size: var(--type-12);
        }

        .row[aria-selected="true"] .action {
            color: var(--color-ink);
            font-weight: 700;
        }

        .time {
            grid-column: 4;
            text-align: right;
            white-space: nowrap;
        }

        .sentence {
            grid-column: 1 / -1;
        }
    }
</style>
