<script lang="ts">
    import ArtifactFrame from "../artifact/ArtifactFrame.svelte";
    import ArtifactEmbed from "../look/groups/ArtifactEmbed.svelte";

    interface Props {
        repoId: string;
        path: string;
        // The height of the whole card.
        height: number;
        onexpand: () => void;
        onheight: (height: number) => void;
        // Not in a note that is only read.
        grip?: (element: HTMLElement) => void;
        onremove?: () => void;
    }
    let { repoId, path, height: first, onexpand, onheight, grip, onremove }: Props = $props();

    // The head of the card and the space under the page.
    const AROUND = 48 + 14;
    const SMALLEST = 160;

    let height = $derived(first);
    // Counts the reloads: each one makes the frame again.
    let loads = $state(0);
    let dragged: { pointer: number; from: number; height: number } | null = null;

    let file = $derived(path.slice(path.lastIndexOf("/") + 1));
    let title = $derived(file.replace(/\.html?$/i, ""));
    let folder = $derived(path.split("/").slice(-3, -1).join(" / "));

    function set(next: number): void {
        height = Math.max(SMALLEST, Math.round(next));
        onheight(height);
    }

    function down(event: PointerEvent): void {
        const handle = event.currentTarget as HTMLElement;
        handle.setPointerCapture(event.pointerId);
        dragged = { pointer: event.pointerId, from: event.clientY, height };
        event.preventDefault();
    }

    function move(event: PointerEvent): void {
        if (dragged?.pointer !== event.pointerId) return;
        set(dragged.height + event.clientY - dragged.from);
    }

    function key(event: KeyboardEvent): void {
        const step = event.key === "ArrowDown" ? 20 : event.key === "ArrowUp" ? -20 : 0;
        if (!step) return;
        event.preventDefault();
        set(height + step);
    }
</script>

<div class="card" style:height="{height}px">
    <ArtifactEmbed {title} place={folder} onreload={() => loads++} {onexpand} {grip} {onremove}>
        <div class="page">
            {#key loads}
                <ArtifactFrame {repoId} {path} mode="embed" height={height - AROUND} />
            {/key}
            <!-- The page takes the clicks, so this lies over it until it is selected. -->
            <button type="button" class="cover" aria-label="Select page"></button>
        </div>
    </ArtifactEmbed>
    <button
        type="button"
        class="handle"
        aria-label="Change height"
        onpointerdown={down}
        onpointermove={move}
        onpointerup={() => (dragged = null)}
        onpointercancel={() => (dragged = null)}
        onkeydown={key}
    ></button>
</div>

<style>
    .card {
        position: relative;
        display: flex;
        flex-direction: column;
    }

    .card > :global(.embed) {
        flex: 1;
        min-height: 0;
    }

    .page {
        position: relative;
        flex: 1;
        min-height: 0;
    }

    .cover {
        position: absolute;
        inset: 0;
        padding: 0;
        border: 0;
        background: transparent;
        cursor: pointer;
    }

    :global(.cm-selected) > .card {
        border-radius: var(--radius-card);
        outline: var(--focus-ring);
    }

    :global(.cm-selected) .cover {
        display: none;
    }

    .page :global(.embed) {
        border: 0;
        border-radius: 0;
    }

    .handle {
        position: absolute;
        right: var(--size-18);
        bottom: 0;
        left: var(--size-18);
        height: var(--size-8);
        padding: 0;
        border: 0;
        border-radius: var(--radius-round);
        background: transparent;
        cursor: ns-resize;
        touch-action: none;
    }

    .handle:hover,
    .handle:focus-visible {
        background: var(--color-hair);
    }
</style>
