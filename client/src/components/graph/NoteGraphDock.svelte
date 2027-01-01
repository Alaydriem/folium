<script lang="ts">
    import type { Snippet } from "svelte";
    import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
    import NoteGraphPanel from "./NoteGraphPanel.svelte";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        shown: boolean;
        // The note.
        children: Snippet;
    }
    let { repoId, path, active, shown, children }: Props = $props();

    // Under this width the graph beside a note would leave the note too little room.
    const BESIDE = 648;

    const requests = NoteGraphRequests.shared;
    const open = requests.open;
    let docked = $derived($open.has(NoteGraphRequests.key(repoId, path)));
    // Measured here: a size container would hold the pickers and sheets that cover the window.
    let width = $state(0);
    const over = $derived(docked && width > 0 && width < BESIDE);
    let panel = $state<HTMLElement>();

    /** Whether the graph shows and covers the note. */
    export function liesOver(): boolean {
        // The rule for a narrow window is only in the styles, so the page is asked.
        return !!panel && (over || getComputedStyle(panel).position === "absolute");
    }
</script>

<div class="dock" data-over={over ? "" : undefined} bind:clientWidth={width}>
    <div class="main">
        {@render children()}
    </div>
    {#if docked}
        <aside class="panel" aria-label="Graph of this note" bind:this={panel}>
            <NoteGraphPanel
                repo={repoId}
                {path}
                {active}
                {shown}
                onClose={() => requests.close(repoId, path)}
            />
        </aside>
    {/if}
</div>

<style>
    .dock {
        position: relative;
        display: flex;
        width: 100%;
        height: 100%;
        min-height: 0;
    }

    .main {
        position: relative;
        flex: 1;
        min-width: 0;
        height: 100%;
    }

    /* 528 px, the width of the graph beside a note. */
    .panel {
        flex: none;
        width: calc(var(--size-48) * 11);
        height: 100%;
        border-left: var(--line-width) solid var(--color-hair);
    }

    @container folium (max-width: 899.98px) {
        .panel {
            position: absolute;
            inset: 0;
            width: auto;
            border-left: 0;
        }
    }

    /* The note has buttons on the layer of the menus, which would take the presses. */
    @container folium (min-width: 560px) and (max-width: 899.98px) {
        .panel {
            z-index: var(--layer-menu);
        }
    }

    /* The same in a narrow side of a wide window. */
    .dock[data-over] .panel {
        position: absolute;
        inset: 0;
        z-index: var(--layer-menu);
        width: auto;
        border-left: 0;
    }

    .dock[data-over] :global(.length-marks) {
        display: none;
    }
</style>
