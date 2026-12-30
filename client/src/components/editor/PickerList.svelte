<script lang="ts">
    import { EntryLook } from "../look/parts/EntryLook";
    import type { PickerState } from "../../js/app/editor/PickerState";
    import type { EntryKind, SearchHit } from "../../js/bindings";
    import LinkPicker from "../look/panels/LinkPicker.svelte";
    import type { GlyphName } from "../look/parts/GlyphName";
    import Glyph from "../look/parts/Glyph.svelte";
    import MenuItem from "../look/rows/MenuItem.svelte";

    interface Props {
        state: PickerState;
        // The folder of the note, where a new note goes.
        folder: string;
        // Whether the last row leads to the whole search.
        everything?: boolean;
        onpick: (index: number) => void;
    }
    let { state, folder, everything = false, onpick }: Props = $props();

    const glyphs: Record<EntryKind, GlyphName> = {
        Folder: "folder",
        Note: "note",
        Artifact: "artifact",
        Image: "image",
        Pdf: "page",
        Text: "attach",
        Other: "attach",
    };

    let name = $derived(state.query.trim());
    // The new note comes after the hits, and the whole search after that.
    let allAt = $derived(state.hits.length + (name ? 1 : 0));
    let found = $derived(name && state.found ? `${state.found} found` : "");

    function spaced(path: string): string {
        return path.split("/").filter(Boolean).join(" / ");
    }

    function parent(hit: SearchHit): string {
        return hit.path.slice(0, hit.path.lastIndexOf("/") + 1);
    }

    function place(hit: SearchHit): string {
        return hit.group === "Text" ? "in the text" : spaced(parent(hit));
    }

    // A screen reader hears the folders one by one, not the signs between them.
    function within(path: string): string {
        const names = path.split("/").filter(Boolean);
        return names.length > 0 ? `in ${names.join(", ")}` : "";
    }

    // What a screen reader hears of a row: its title, and what stands at the right.
    function spoken(label: string, more: string): string {
        return more ? `${label}, ${more}` : label;
    }
</script>

{#snippet row(
    index: number,
    label: string,
    keys: string,
    more: string,
    glyph: GlyphName,
    color: string,
)}
    <!-- The press must not take the focus from the text. -->
    <MenuItem
        role="option"
        {label}
        {keys}
        aria-label={spoken(label, more)}
        aria-keyshortcuts={undefined}
        aria-selected={index === state.selected}
        state={index === state.selected ? "selected" : "plain"}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => onpick(index)}
    >
        {#snippet icon()}<Glyph name={glyph} {color} />{/snippet}
    </MenuItem>
{/snippet}

<LinkPicker {everything}>
    {#each state.hits as hit, index (hit.path)}
        {@render row(
            index,
            EntryLook.label(hit.title),
            place(hit),
            hit.group === "Text" ? "in the text" : within(parent(hit)),
            glyphs[hit.kind],
            "currentColor",
        )}
    {/each}
    {#if name}
        {@render row(
            state.hits.length,
            `New note “${name}”`,
            folder ? `in ${spaced(folder)}` : "",
            within(folder),
            "plus",
            "currentColor",
        )}
    {/if}
    {#if everything}
        {@render row(allAt, "Search everything", found, found, "search", "var(--color-accent)")}
    {/if}
</LinkPicker>
