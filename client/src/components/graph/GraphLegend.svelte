<script lang="ts">
    import type { PictureSource } from "../../js/app/graph/PictureSource";
    import type { ContextMenu } from "../../js/app/overlay/ContextMenu";
    import type { MenuEntry } from "../../js/app/overlay/MenuEntry";
    import Dot from "../look/parts/Dot.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import Switch from "../look/parts/Switch.svelte";

    interface Props {
        manager: PictureSource;
        contextMenu: ContextMenu;
        // The map names its folders itself and shows every note.
        map?: boolean;
        // Off where each notebook lists the colors of its folders under its name.
        colors?: boolean;
    }
    let { manager, contextMenu, map = false, colors = true }: Props = $props();

    let scene = $derived(manager.scene);
    let summary = $derived.by(() => {
        void $scene;
        return manager.summary();
    });

    function folderMenu(event: MouseEvent, folder: string): void {
        if (folder === "") return;
        const entries: MenuEntry[] = [
            {
                label: "Leave out of the graph",
                icon: "eye-off",
                pick: () => void manager.leaveOut(folder),
            },
        ];
        contextMenu.open(event, folder, entries, { kind: "folder" });
    }
</script>

<div class="legend">
    <div class="folders" role="group" aria-label="Folder colors">
        {#each map || !colors ? [] : summary.folders as row (row.folder)}
            <button
                type="button"
                class="folder"
                aria-haspopup={row.folder ? "menu" : undefined}
                title="{row.count} notes"
                onclick={(event) => folderMenu(event, row.folder)}
                oncontextmenu={(event) => folderMenu(event, row.folder)}
            >
                <Dot color="var({row.color})" />
                <span>{row.folder || "Other folders"}</span>
            </button>
        {/each}
        {#each summary.leftOut as out (out.folder)}
            <button
                type="button"
                class="folder out"
                title="Show in the graph again"
                onclick={() => void manager.showFolder(out.folder)}
            >
                <Glyph name="hidden" />
                <span>{out.label ?? out.folder} ({out.count})</span>
            </button>
        {/each}
    </div>
    {#if !map}
        <div class="unlinked">
            <span>Show notes with no links ({summary.unlinked})</span>
            <Switch
                label="Show notes with no links"
                on={summary.unlinkedShown}
                onchange={(on) => manager.showUnlinked(on)}
            />
        </div>
    {/if}
</div>

<style>
    .legend {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        justify-content: space-between;
        gap: var(--size-8) var(--size-18);
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .folders {
        display: flex;
        flex: 1 1 0;
        flex-wrap: wrap;
        gap: var(--size-4) var(--size-18);
        min-width: 0;
        max-height: var(--size-62);
        overflow-y: auto;
        padding: var(--focus-space);
    }

    .folder {
        --glyph-size: var(--size-14);
        display: flex;
        align-items: center;
        gap: var(--size-8);
        border-radius: var(--radius-row);
    }

    .out {
        color: var(--color-quiet);
    }

    .unlinked {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-12);
    }

    @media (pointer: coarse) {
        .folder {
            min-height: var(--size-touch);
        }
    }

    @container folium (max-width: 559.98px) {
        .folders {
            flex-basis: 100%;
        }
    }
</style>
