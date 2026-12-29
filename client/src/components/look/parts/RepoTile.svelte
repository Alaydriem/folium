<script lang="ts">
    import type { IconName } from "./IconName";
    import RepoSign from "./RepoSign.svelte";

    interface Props {
        // A CSS color value made of a token.
        color: string;
        // Takes the place of the plain shape, as in the mark.
        icon?: IconName | null;
    }
    let { color, icon = null }: Props = $props();
</script>

<!-- The part that holds the tile can set --tile-size and --mark-size. -->
<span class="sign" style:--dye={color}>
    <RepoSign {color} {icon} />
</span>

<style>
    .sign {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--tile-size, var(--size-24));
        height: var(--tile-size, var(--size-24));
        border-radius: var(--radius-row);
        background: color-mix(in srgb, var(--dye) 22%, transparent);
    }

    .sign :global(.mark) {
        --mark-size: var(--tile-mark, var(--size-16));
    }
</style>
