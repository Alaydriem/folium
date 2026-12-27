<script lang="ts">
    import type { Snippet } from "svelte";
    import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
    import NoteGraphPanel from "./NoteGraphPanel.svelte";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        // The note.
        children: Snippet;
    }
    let { repoId, path, active, children }: Props = $props();

    const requests = NoteGraphRequests.shared;
    const open = requests.open;
    let shown = $derived($open.has(NoteGraphRequests.key(repoId, path)));
</script>

<div class="dock">
    <div class="main">
        {@render children()}
    </div>
    {#if shown}
        <aside class="panel" aria-label="Graph of this note">
            <NoteGraphPanel
                repo={repoId}
                {path}
                {active}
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
</style>
