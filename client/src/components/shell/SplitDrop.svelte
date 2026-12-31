<script lang="ts">
    import { onDestroy } from "svelte";
    import { FileActions } from "../../js/app/FileActions";
    import { TreeDrag } from "../../js/app/files/TreeDrag";
    import { DropEdge } from "./DropEdge";
    import { ShellContext } from "./ShellContext";
    import { TabDrag } from "./TabDrag";
    import { TargetKinds } from "./TargetKinds";

    interface Props {
        // A file of the list was opened on a side.
        onopened?: () => void;
    }
    let { onopened }: Props = $props();

    const services = ShellContext.use();
    const { tabs } = services;
    const tabState = tabs.state;
    const dragged = TabDrag.shared.tab;
    const row = TreeDrag.shared.view;

    let side = $state<"left" | "right" | null>(null);
    let area = $state<HTMLElement>();
    // The place of the area at the last drag event. It can be gone when the drop arrives.
    let box: DOMRect | null = null;
    // A tab that was closed in the middle of its drag takes no side.
    const tab = $derived($tabState.tabs.some((one) => one.id === $dragged));
    // One row of a file that has a screen.
    const file = $derived(
        $row && $row.count === 1 && TargetKinds.of($row.entry.kind) ? $row : null,
    );
    const takes = $derived(tab || !!file);

    function dragOf(event: DragEvent): "tab" | "file" | null {
        if (event.dataTransfer?.types.includes(TabDrag.TYPE)) return "tab";
        return TreeDrag.shared.in(event.dataTransfer) ? "file" : null;
    }

    function over(event: DragEvent): void {
        const of = dragOf(event);
        if (!of) return;
        box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        side = DropEdge.side(event.clientX, box, of);
        if (side) event.preventDefault();
    }

    function take(of: "tab" | "file", at: "left" | "right"): void {
        if (of === "tab") {
            const tabId = $dragged;
            if (!tabId) return;
            TabDrag.shared.end();
            void tabs.dragBeside(tabId, at);
            return;
        }
        const entry = TreeDrag.shared.current;
        if (!entry) return;
        TreeDrag.shared.end();
        void new FileActions(services).dragBeside(entry.repoId, entry, at);
        onopened?.();
    }

    function drop(event: DragEvent): void {
        const of = dragOf(event);
        side = null;
        const at = of && box ? DropEdge.side(event.clientX, box, of) : null;
        if (!of || !at) return;
        event.preventDefault();
        take(of, at);
    }

    // The side under a finger, which gives no drag events and can be anywhere in the window.
    function under(x: number, y: number, of: "tab" | "file"): "left" | "right" | null {
        if (!area?.contains(document.elementFromPoint(x, y))) return null;
        return DropEdge.side(x, area.getBoundingClientRect(), of);
    }

    onDestroy(
        TabDrag.shared.finger.subscribe((finger) => {
            if (!finger) return;
            const at = tab ? under(finger.x, finger.y, "tab") : null;
            side = finger.down ? null : at;
            if (finger.down && at) take("tab", at);
        }),
    );

    // Runs after the area of a first move is on the page.
    $effect(() => {
        if (file?.pointer === "touch") side = under(file.x, file.y, "file");
    });

    onDestroy(
        TreeDrag.shared.onPut((x, y) => {
            const at = file ? under(x, y, "file") : null;
            if (at) take("file", at);
            return !!at;
        }),
    );

    $effect(() => {
        if (!takes) side = null;
    });
</script>

<!-- It lies over the frames of artifacts, which would take the drag. For a file only the two
     edges take events, so that a drop in the middle reaches the page. -->
{#if takes}
    <div
        class={["drop", { edges: !tab }]}
        role="presentation"
        data-testid="split-drop"
        style:--edge="max({DropEdge.FILE * 100}%, {DropEdge.LEAST}px)"
        bind:this={area}
        ondragover={over}
        ondragleave={() => (side = null)}
        ondrop={drop}
    >
        {#if !tab}
            <div class="strip left" data-testid="split-strip-left"></div>
            <div class="strip right" data-testid="split-strip-right"></div>
        {/if}
        {#if side}
            <div class={["side", side]} data-testid="split-drop-side" aria-hidden="true">
                <span class="words">Open on the {side}</span>
            </div>
        {/if}
    </div>
{/if}

<style>
    .drop {
        position: absolute;
        z-index: var(--layer-menu);
        inset: 0;
    }

    /* Below a sidebar that lies over the page, which keeps its rows for the drag. */
    .drop.edges {
        z-index: var(--layer-handle);
        pointer-events: none;
    }

    .strip {
        position: absolute;
        top: 0;
        bottom: 0;
        width: var(--edge);
        pointer-events: auto;
    }

    .side {
        display: flex;
        align-items: center;
        justify-content: center;
        position: absolute;
        top: 0;
        bottom: 0;
        width: 50%;
        box-sizing: border-box;
        border: var(--size-2) dashed var(--color-accent);
        border-radius: var(--radius-pane);
        background: color-mix(in srgb, var(--color-accent-wash) 60%, transparent);
        pointer-events: none;
    }

    .words {
        padding: var(--size-10) var(--size-14);
        border-radius: var(--radius-row-large);
        background: var(--color-lift);
        box-shadow: var(--shadow-pop);
        color: var(--color-ink);
        font-size: var(--type-14);
        line-height: var(--leading-20);
    }

    .strip.left,
    .side.left {
        left: 0;
    }

    .strip.right,
    .side.right {
        right: 0;
    }
</style>
