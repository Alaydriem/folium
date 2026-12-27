<script lang="ts">
    import PopMenu from "../groups/PopMenu.svelte";
    import Glyph from "../parts/Glyph.svelte";
    import type { GlyphName } from "../parts/GlyphName";
    import MenuItem from "../rows/MenuItem.svelte";

    interface Props {
        label: string;
        items: {
            label: string;
            glyph: GlyphName;
            chosen?: boolean;
            disabled?: boolean;
            run: () => void;
        }[];
        // Given when a key opened the menu. Then the menu takes the focus.
        onclose?: () => void;
    }
    let { label, items, onclose }: Props = $props();
</script>

<PopMenu {label} {onclose}>
    {#each items as item (item.label)}
        <MenuItem
            label={item.label}
            role={item.chosen === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={item.chosen}
            aria-disabled={item.disabled || undefined}
            state={item.chosen ? "selected" : "plain"}
            tabindex={-1}
            onclick={() => {
                if (!item.disabled) item.run();
            }}
        >
            {#snippet icon()}<Glyph name={item.glyph} color="currentColor" />{/snippet}
        </MenuItem>
    {/each}
</PopMenu>
