<script lang="ts">
    import type { PickerState } from "../../js/app/editor/PickerState";
    import LinkPicker from "../look/panels/LinkPicker.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import MenuItem from "../look/rows/MenuItem.svelte";
    import SectionLabel from "../look/rows/SectionLabel.svelte";

    interface Props {
        state: PickerState;
        // The folder of the note, where a new note goes.
        folder: string;
        onpick: (index: number) => void;
    }
    let { state, folder, onpick }: Props = $props();

    let name = $derived(state.query.trim());

    function spaced(path: string): string {
        return path.split("/").filter(Boolean).join(" / ");
    }

    function section(path: string): string {
        return /\.md$/i.test(path) ? "Notes" : "Artifacts";
    }

    function glyph(path: string): "note" | "artifact" | "image" {
        if (/\.html?$/i.test(path)) return "artifact";
        return /\.(png|jpe?g|gif|webp|svg)$/i.test(path) ? "image" : "note";
    }
</script>

<LinkPicker>
    {#each state.choices as choice, index (choice.path)}
        {#if index === 0 || section(choice.path) !== section(state.choices[index - 1].path)}
            <div class="section" role="presentation">
                <SectionLabel text={section(choice.path)} />
            </div>
        {/if}
        <!-- The press must not take the focus from the text. -->
        <MenuItem
            role="option"
            label={choice.title}
            keys={spaced(choice.folder)}
            aria-keyshortcuts={undefined}
            aria-selected={index === state.selected}
            state={index === state.selected ? "selected" : "plain"}
            onmousedown={(event) => event.preventDefault()}
            onclick={() => onpick(index)}
        >
            {#snippet icon()}<Glyph name={glyph(choice.path)} color="currentColor" />{/snippet}
        </MenuItem>
    {/each}
    {#if name}
        <MenuItem
            role="option"
            label="New note “{name}”"
            keys={folder ? `in ${spaced(folder)}` : ""}
            aria-keyshortcuts={undefined}
            aria-selected={state.selected === state.choices.length}
            state={state.selected === state.choices.length ? "selected" : "plain"}
            onmousedown={(event) => event.preventDefault()}
            onclick={() => onpick(state.choices.length)}
        >
            {#snippet icon()}<Glyph name="plus" color="currentColor" />{/snippet}
        </MenuItem>
    {/if}
</LinkPicker>

<style>
    .section {
        padding: var(--size-6) var(--size-11) var(--size-2);
    }
</style>
