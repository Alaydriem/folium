<script lang="ts">
    import { TreeDrag } from "../../js/app/files/TreeDrag";
    import Glyph from "../look/parts/Glyph.svelte";

    // Takes the place of the bottom bar while a finger drags a row.
    const view = TreeDrag.shared.view;
</script>

<div class="drop" data-drop-bar>
    <div class={["pill", { over: $view?.over === "bar" }]}>
        <Glyph name="search" color="var(--color-accent)" />
        <span>Drop here to find a folder</span>
    </div>
</div>

<style>
    /* As high as the bar that it replaces, so that the list does not move under the finger. */
    .drop {
        flex: none;
        padding: var(--size-8) var(--inset-phone) max(var(--size-24), var(--inset-bottom));
        background: var(--color-surface);
    }

    .pill {
        --glyph-size: var(--size-22);
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--size-14);
        height: var(--size-62);
        border-radius: var(--radius-dock);
        background: var(--color-lift);
        box-shadow: var(--shadow-dock);
        color: var(--color-ink);
        font-size: var(--type-16);
        line-height: var(--leading-24);
    }

    .over {
        background: var(--color-accent-wash);
        color: var(--color-accent);
    }
</style>
