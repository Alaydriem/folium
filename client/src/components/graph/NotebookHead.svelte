<script lang="ts">
    import type { Repo } from "../../js/bindings";
    import type { GraphManager } from "../../js/app/graph/GraphManager";
    import type { ContextMenu } from "../../js/app/overlay/ContextMenu";
    import Dot from "../look/parts/Dot.svelte";
    import RepoSign from "../look/parts/RepoSign.svelte";
    import { RepoDye } from "../repos/RepoDye";

    interface Props {
        repo: Repo;
        manager: GraphManager;
        // The notes of the notebook, when they are counted.
        count?: number;
        contextMenu: ContextMenu;
        // How much room the folder colors have on the screen, which is the width of the circle of
        // the notebook. 0 when they have no place.
        room: number;
    }
    let { repo, manager, count, contextMenu, room }: Props = $props();

    let strip: HTMLDivElement;
    // The folder colors are wider than the circle.
    let crowded = $state(false);

    let scene = $derived(manager.scene);
    let notes = $derived.by(() => {
        void $scene;
        return count ?? manager.everything().nodes.length;
    });
    let folders = $derived.by(() => {
        void $scene;
        return manager.everything().palette.rows();
    });

    $effect(() => {
        void folders;
        crowded = !room || strip.offsetWidth > room;
    });

    // The notes of no folder cannot be left out.
    function folderMenu(event: MouseEvent, folder: string): void {
        if (folder === "") return;
        contextMenu.open(
            event,
            folder,
            [
                {
                    label: "Leave out of the graph",
                    icon: "eye-off",
                    pick: () => void manager.leaveOut(folder),
                },
            ],
            { kind: "folder" },
        );
    }
</script>

<div class="title">
    <span class="sign" style:--dye={RepoDye.of(repo.settings)}>
        <RepoSign color={RepoDye.of(repo.settings)} icon={RepoDye.icon(repo.settings)} />
    </span>
    <bdi class="name">{repo.name}</bdi>
    <span class="count">{notes} {notes === 1 ? "note" : "notes"}</span>
</div>
<div
    class={["folders", { crowded }]}
    role="group"
    aria-label="Folder colors of {repo.name}"
    bind:this={strip}
>
    {#each folders as row (row.folder)}
        <button
            type="button"
            class="folder"
            aria-haspopup={row.folder ? "menu" : undefined}
            onclick={(event) => folderMenu(event, row.folder)}
            oncontextmenu={(event) => folderMenu(event, row.folder)}
        >
            <Dot color="var({row.color})" />
            <span>{row.folder || "Other folders"}</span>
        </button>
    {/each}
</div>

<style>
    .title,
    .folders {
        display: flex;
        justify-content: center;
        align-items: center;
        white-space: nowrap;
    }

    .title {
        gap: var(--size-8);
    }

    .sign {
        --mark-size: var(--size-16);
        display: flex;
        align-items: center;
        justify-content: center;
        width: var(--size-24);
        height: var(--size-24);
        border-radius: var(--radius-row);
        background: color-mix(in srgb, var(--dye) 22%, transparent);
    }

    .name {
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-22);
    }

    .count {
        color: var(--color-quiet);
        font-size: var(--type-13);
    }

    .folders {
        width: fit-content;
        margin-inline: auto;
        gap: var(--size-14);
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .folder {
        display: flex;
        align-items: center;
        gap: var(--size-6);
        border-radius: var(--radius-row);
        pointer-events: auto;
    }

    /* On a phone the colors lie over the notes. They show only when they have room. A finger
       goes through to the picture, which opens the menu of a color when the tap hits nothing
       of its own. */
    @container folium (max-width: 559.98px) {
        .folder {
            pointer-events: none;
        }

        .crowded {
            visibility: hidden;
        }
    }

    @media (pointer: coarse) {
        .folder {
            min-height: var(--size-touch);
        }
    }
</style>
