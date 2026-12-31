<script lang="ts">
    import { onDestroy } from "svelte";
    import { DropGuard } from "../../js/app/files/DropGuard";
    import { TreeDrag } from "../../js/app/files/TreeDrag";
    import { EntryLook } from "../look/parts/EntryLook";
    import Glyph from "../look/parts/Glyph.svelte";
    import type { GlyphName } from "../look/parts/GlyphName";
    import { RowMark } from "./RowMark";

    // The room between the pointer and the label.
    const GAP = 6;
    // A finger is wide, so the label stands well above it.
    const ABOVE = 32;

    const view = TreeDrag.shared.view;

    let width = $state(0);
    let height = $state(0);

    const kind = $derived($view?.entry.kind);
    const glyph: GlyphName = $derived(
        kind === "Folder" ? "folder" : ((kind && RowMark.file(kind)?.glyph) ?? "note"),
    );
    const folder = $derived($view?.to?.slice($view.to.lastIndexOf("/") + 1));
    const where = $derived(
        $view?.to === null
            ? "to the top of the notebook"
            : folder === undefined
              ? ""
              : `to ${folder}`,
    );
    // The label stays in the window.
    const touch = $derived($view?.pointer === "touch");
    const x = $derived(($view?.x ?? 0) + (touch ? -width / 2 : GAP));
    const y = $derived(($view?.y ?? 0) + (touch ? -height - ABOVE : GAP));
    const left = $derived(Math.max(0, Math.min(x, window.innerWidth - width)));
    const top = $derived(Math.max(0, Math.min(y, window.innerHeight - height)));

    onDestroy(DropGuard.onEnd(() => TreeDrag.shared.away()));

    // Comes before the place under the pointer, which then names its folder.
    function follow(event: DragEvent): void {
        if (!TreeDrag.shared.in(event.dataTransfer)) return;
        TreeDrag.shared.at(event.clientX, event.clientY, undefined);
    }
</script>

<svelte:window ondragovercapture={follow} />

{#if $view}
    <div
        class="label"
        data-testid="drag-label"
        aria-hidden="true"
        style:left="{left}px"
        style:top="{top}px"
        bind:offsetWidth={width}
        bind:offsetHeight={height}
    >
        <Glyph name={glyph} color="var(--color-accent)" />
        <span class="words">
            <span class="name">
                {$view.count > 1 ? `${$view.count} items` : EntryLook.label($view.entry.name)}
            </span>
            {#if where}<span class="to">{where}</span>{/if}
        </span>
    </div>
{/if}

<style>
    .label {
        --glyph-size: var(--size-18);
        position: absolute;
        z-index: var(--layer-toast);
        display: flex;
        align-items: center;
        gap: var(--size-12);
        max-width: var(--width-pop);
        padding: var(--size-10) var(--size-20) var(--size-10) var(--size-14);
        border-radius: var(--radius-row-large);
        background: var(--color-lift);
        box-shadow: var(--shadow-pop);
        pointer-events: none;
    }

    .words {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .name,
    .to {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .name {
        color: var(--color-ink);
        font-size: var(--type-14);
        line-height: var(--leading-20);
    }

    .to {
        color: var(--color-soft);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }
</style>
