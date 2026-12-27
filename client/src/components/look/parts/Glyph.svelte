<script lang="ts">
    import type { GlyphName } from "./GlyphName";
    import { GlyphPaths } from "./GlyphPaths";

    interface Props {
        name: GlyphName;
        // A CSS color value made of a token. Without it the icon takes the color of the text.
        color?: string;
    }
    let { name, color }: Props = $props();
</script>

<svg viewBox="0 0 256 256" fill="none" aria-hidden="true" focusable="false" style:color>
    <path
        d={GlyphPaths.all[name]}
        stroke="currentColor"
        stroke-width="13"
        stroke-linecap="round"
        stroke-linejoin="round"
    />
</svg>

<style>
    /* The part that holds the icon sets --glyph-size. */
    svg {
        flex: none;
        width: var(--glyph-size, var(--size-18));
        height: var(--glyph-size, var(--size-18));
        color: var(--color-soft);
    }
</style>
