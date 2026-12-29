<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import { DropGuard } from "../../js/app/files/DropGuard";
    import { TreeDrag } from "../../js/app/files/TreeDrag";
    import { MenuTarget } from "../../js/app/overlay/MenuTarget";
    import type { Repo } from "../../js/bindings/Repo";
    import Glyph from "../look/parts/Glyph.svelte";
    import RepoSign from "../look/parts/RepoSign.svelte";
    import { RepoDye } from "../repos/RepoDye";
    import { NotebookDrop } from "./NotebookDrop";
    import { NotebookMenu } from "./NotebookMenu";
    import type { ShellServices } from "./ShellServices";

    interface Props {
        services: ShellServices;
        repo: Repo;
        open: boolean;
        hidden: boolean;
        // Why sync of this notebook waits for the person, or empty.
        waits: string;
        onpress: () => void;
        onkeys: (event: KeyboardEvent) => void;
    }
    let { services, repo, open, hidden, waits, onpress, onkeys }: Props = $props();

    const menu = untrack(() => new NotebookMenu(services));
    const color = $derived(RepoDye.of(repo.settings));

    // Taken once. An attachment that is read again is set up again, which closes its menu.
    const attach = untrack(() =>
        MenuTarget.attach({
            get title() {
                return repo.name;
            },
            entries: () => menu.entries(repo.id),
            overlays: services.overlays,
        }),
    );

    // The row is the top of the tree of its notebook. A hidden notebook and a gone folder
    // take nothing.
    const takes = $derived(!hidden && !repo.missing);
    let dropOn = $state(false);
    const dragView = TreeDrag.shared.view;
    const taking = $derived(
        $dragView?.repoId === repo.id && $dragView.over === "notebook" && $dragView.to === null,
    );

    const drops = untrack(() => new NotebookDrop(services, repo.id, () => takes));

    function over(event: DragEvent): void {
        if (drops.over(event)) dropOn = true;
    }

    function drop(event: DragEvent): void {
        dropOn = false;
        drops.drop(event);
    }

    onDestroy(DropGuard.onEnd(() => (dropOn = false)));

    function more(event: MouseEvent): void {
        services.overlays.contextMenu.open(event, repo.name, menu.entries(repo.id));
    }
</script>

<div
    class={["notebook", { hidden, takes: taking }]}
    role="presentation"
    data-notebook-row={repo.id}
    data-drop-target={dropOn || taking || undefined}
    ondragover={over}
    ondragleave={(event) =>
        !event.currentTarget.contains(event.relatedTarget as Node | null) && (dropOn = false)}
    ondrop={drop}
    onpaste={(event) => drops.paste(event)}
    {@attach attach}
>
    <button
        type="button"
        class="name"
        data-notebook={repo.id}
        aria-expanded={open}
        aria-disabled={hidden || undefined}
        onclick={onpress}
        onkeydown={onkeys}
    >
        <span class="arrow">
            <Glyph name={open ? "down" : "right"} color="var(--color-quiet)" />
        </span>
        <span class="mark" style:--dye={color}>
            <RepoSign {color} icon={RepoDye.icon(repo.settings)} />
        </span>
        <span class="text" title={repo.name}>{repo.name}</span>
    </button>
    {#if waits}
        <button
            type="button"
            class="side"
            aria-label={waits}
            title={waits}
            onclick={() => void services.tabs.reveal({ kind: "sync", repoId: repo.id })}
        >
            <Glyph name="alert" color="var(--color-sun)" />
        </button>
    {/if}
    <button
        type="button"
        class="side more"
        aria-haspopup="menu"
        aria-label="Menu of {repo.name}"
        onclick={more}
    >
        <Glyph name="more" color="var(--color-quiet)" />
    </button>
    <button
        type="button"
        class="side"
        aria-label="{hidden ? 'Show' : 'Hide'} {repo.name}"
        onclick={() => void services.shown.toggle(repo.id)}
    >
        <Glyph name={hidden ? "hidden" : "eye"} color="var(--color-quiet)" />
    </button>
</div>

<style>
    .notebook {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-2);
        height: var(--size-34);
        padding: 0 var(--size-4) 0 var(--size-9);
        border-radius: var(--radius-control);
    }

    .name {
        display: flex;
        flex: 1;
        align-items: center;
        gap: var(--size-10);
        min-width: 0;
        height: 100%;
    }

    .arrow {
        --glyph-size: var(--size-12);
        display: flex;
        flex: none;
    }

    .mark {
        --mark-size: var(--size-16);
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--size-24);
        height: var(--size-24);
        border-radius: var(--radius-row);
        background: color-mix(in srgb, var(--dye) 22%, transparent);
    }

    .text {
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-14);
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .side {
        --glyph-size: var(--size-16);
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--size-25);
        height: var(--size-28);
        border-radius: var(--radius-control);
    }

    .hidden .name,
    .hidden .side {
        opacity: var(--opacity-far);
    }

    .notebook[data-drop-target] {
        box-shadow: inset 0 0 0 var(--size-2) var(--color-accent);
    }

    .notebook:global([data-menu-open]) {
        background: var(--color-lift);
    }

    .notebook.takes {
        background: var(--color-accent-wash);
        box-shadow: none;
    }

    .takes .text {
        color: var(--color-accent);
    }

    @media (hover: hover) {
        .notebook:hover {
            background: var(--color-lift);
        }

        /* Takes no room until it shows, and stays reachable by Tab. */
        .more {
            width: 0;
            margin-left: calc(-1 * var(--size-2));
            overflow: hidden;
            opacity: 0;
        }

        .notebook:hover .more,
        .notebook:focus-within .more,
        .notebook:global([data-menu-open]) .more {
            width: var(--size-25);
            margin-left: 0;
            opacity: 1;
        }
    }

    @media (hover: hover) {
        .notebook.takes:hover {
            background: var(--color-accent-wash);
        }
    }

    @media (pointer: coarse) {
        .notebook {
            height: var(--size-touch);
        }
    }
</style>
