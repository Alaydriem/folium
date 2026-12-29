<script lang="ts">
    import { MenuGlyph } from "../../overlay/MenuGlyph";
    import Glyph from "./Glyph.svelte";
    import type { IconName } from "./IconName";

    interface Props {
        // A CSS color value made of a token.
        color: string;
        // Takes the place of the plain shape.
        icon?: IconName | null;
    }
    let { color, icon = null }: Props = $props();
</script>

<!-- The part that holds the mark sets --mark-size and --mark-radius. -->
<span class={["mark", { icon }]} aria-hidden="true" style:background={icon ? null : color}>
    {#if icon}<Glyph name={MenuGlyph.of(icon)} {color} />{/if}
</span>

<style>
    .mark {
        display: flex;
        flex: none;
        width: var(--mark-size, var(--size-22));
        height: var(--mark-size, var(--size-22));
        border-radius: var(
            --mark-radius,
            var(--size-20) var(--size-20) var(--size-20) var(--size-4)
        );
        --glyph-size: var(--mark-size, var(--size-22));
    }

    .icon {
        border-radius: 0;
    }
</style>
