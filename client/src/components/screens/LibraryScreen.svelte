<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import { LibraryManager } from "../../js/app/LibraryManager";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { MENU_DIVIDER, type MenuEntry } from "../../js/app/overlay/Menu";
    import type { ArtifactItem } from "../../js/bindings";
    import Chip from "../look/parts/Chip.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import LibraryCard from "../library/LibraryCard.svelte";
    import type { LibraryView } from "../library/LibraryView";
    import { LibraryFolders } from "../library/LibraryFolders";
    import { LinkingNotes } from "../library/LinkingNotes";
    import { ShellContext } from "../shell/ShellContext";
    import StateView from "../shell/StateView.svelte";
    import { TabLook } from "../shell/TabLook";
    import { TargetKinds } from "../shell/TargetKinds";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
    }
    let { repoId }: Props = $props();

    const services = ShellContext.use();
    const repo = untrack(() => repoId);
    const manager = new LibraryManager(services.api, repo);
    const builder = new MenuBuilder(services);
    // "Move to" and "Copy link" read the folders and names of the repo.
    void services.tree.load(repo);
    const { shown, view, state: listState, rows } = manager;
    const { repos } = services.repos;

    const sorts: { id: LibraryView["sort"]; label: string }[] = [
        { id: "changed", label: "Last changed" },
        { id: "name", label: "Name" },
    ];
    const kinds: { id: LibraryView["kind"]; label: string }[] = [
        { id: "all", label: "All" },
        { id: "Artifact", label: "Pages" },
        { id: "Image", label: "Pictures" },
        { id: "Pdf", label: "Documents" },
    ];
    const sortLabel = $derived(sorts.find((entry) => entry.id === $view.sort)!.label);
    const folderLabel = $derived(
        $view.folder ? LibraryFolders.folderName($view.folder) : "All folders",
    );
    const repoName = $derived($repos.find((entry) => entry.id === repo)?.name ?? "");
    // Grows when a note changes, so the cards read again which notes use their files.
    let notesVersion = $state(0);

    let unlisten: (() => void) | null = null;
    let gone = false;
    void manager.load();
    void services.events
        .onRepoChanged((changed) => {
            if (changed.repo_id !== repo) return;
            if (changed.paths.some((path) => path.endsWith(".md"))) notesVersion += 1;
            void manager.changed(changed.paths);
        })
        .then((stop) => {
            if (gone) stop();
            else unlisten = stop;
        });
    onDestroy(() => {
        gone = true;
        unlisten?.();
        manager.cleanup();
    });

    async function open(path: string, kind: ArtifactItem["kind"]): Promise<void> {
        // A PDF opens in the app of the system.
        if (kind === "Pdf") {
            try {
                await services.api.openExternal(repo, path);
            } catch {
                services.overlays.toast.show(`Could not open ${TabLook.name(path)}.`);
            }
            return;
        }
        const target = TargetKinds.of(kind);
        if (target)
            await services.tabs.open({ kind: target, repoId: repo, path }, { newTab: true });
    }

    async function menu(event: MouseEvent | KeyboardEvent, item: ArtifactItem): Promise<void> {
        const entry = {
            path: item.path,
            name: item.path.slice(item.path.lastIndexOf("/") + 1),
            kind: item.kind,
            modified_ms: 0,
            note_count: 0,
            ignored: false,
        };
        if (event instanceof KeyboardEvent && event.key !== "ContextMenu") {
            if (!(event.key === "F10" && event.shiftKey)) {
                builder.key(event, repo, entry);
                return;
            }
        }
        event.preventDefault();
        const card = event.currentTarget as HTMLElement;
        const box = card.getBoundingClientRect();
        const at =
            event instanceof MouseEvent && event.clientX
                ? { clientX: event.clientX, clientY: event.clientY }
                : { clientX: box.left, clientY: box.top + box.height / 2 };
        const notes = await LinkingNotes.of(services.api, repo, item.path);
        const entries = builder.entry(repo, entry);
        if (notes.length > 0) entries.push(MENU_DIVIDER);
        for (const note of notes) {
            entries.push({
                label: `Linked from ${TabLook.name(note)}`,
                icon: "note",
                pick: () =>
                    void services.tabs.open(
                        { kind: "note", repoId: repo, path: note },
                        { newTab: true },
                    ),
            });
        }
        services.overlays.contextMenu.open(
            new MouseEvent("contextmenu", at),
            TabLook.name(item.path),
            entries,
        );
    }

    function order(event: MouseEvent): void {
        const entries: MenuEntry[] = sorts.map((entry) => ({
            label: entry.label,
            icon: "clock" as const,
            on: entry.id === $view.sort,
            pick: () => manager.sortBy(entry.id),
        }));
        services.overlays.contextMenu.open(event, "Order", entries);
    }

    function folders(event: MouseEvent): void {
        const entries: MenuEntry[] = $rows
            .filter((row) => row.entry.kind === "Folder")
            .map((row) => ({
                label: row.entry.path === "" ? "All folders" : row.label,
                icon: "folder" as const,
                on: row.entry.path === $view.folder,
                pick: () => manager.showFolder(row.entry.path),
            }));
        services.overlays.contextMenu.open(event, "Folder", entries);
    }

    // The library of another repo opens in its own tab.
    function otherRepo(event: MouseEvent): void {
        const entries: MenuEntry[] = $repos
            .filter((entry) => !entry.missing)
            .map((entry) => ({
                label: entry.name,
                icon: "library" as const,
                on: entry.id === repo,
                pick: () =>
                    void services.tabs.open(
                        { kind: "library", repoId: entry.id },
                        { newTab: true },
                    ),
            }));
        services.overlays.contextMenu.open(event, "Repo", entries);
    }
</script>

{#snippet menuButton(label: string, onclick: (event: MouseEvent) => void)}
    <button type="button" class="pick" aria-haspopup="menu" {onclick}>
        <span>{label}</span>
        <Glyph name="down" color="var(--color-quiet)" />
    </button>
{/snippet}

<div class="library">
    <div class="head">
        <h1>Artifacts</h1>
        <div class="filter">
            <InputField
                placeholder="Filter by name or folder"
                value={$view.query}
                oninput={(event) => manager.search(event.currentTarget.value)}
            />
        </div>
    </div>
    <div class="chips">
        <div class="line">
            {#each kinds as kind (kind.id)}
                <Chip
                    label={kind.label}
                    selected={$view.kind === kind.id}
                    onclick={() => manager.showKind(kind.id)}
                />
            {/each}
        </div>
        <span class="space"></span>
        <div class="line">
            {#if $repos.length > 1}{@render menuButton(repoName, otherRepo)}{/if}
            {@render menuButton(folderLabel, folders)}
            {@render menuButton(sortLabel, order)}
        </div>
    </div>
    {#if $listState === "failed"}
        <StateView title="The artifacts did not open">
            <PillButton label="Try again" kind="quiet" onclick={() => manager.load()} />
        </StateView>
    {:else if $listState === "ready" && $shown.length === 0}
        {#if $rows.length > 1}
            <StateView title="Nothing matches" />
        {:else}
            <StateView
                title="No artifacts yet"
                message="Pages, pictures and PDF files of this repo show here."
            />
        {/if}
    {:else}
        <div class="grid">
            {#each $shown as item (item.path)}
                <LibraryCard
                    api={services.api}
                    repoId={repo}
                    {item}
                    {notesVersion}
                    onwanted={(path) => manager.wanted(path)}
                    onopen={(entry) => open(entry.path, entry.kind)}
                    onmenu={menu}
                />
            {/each}
        </div>
    {/if}
</div>

<style>
    .library {
        display: flex;
        flex-direction: column;
        gap: var(--size-22);
        height: 100%;
        padding: var(--size-46) var(--size-56) 0;
    }

    .head {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-18);
    }

    h1 {
        flex: 1;
        margin: 0;
        font-size: var(--type-38);
        line-height: var(--leading-44);
        font-weight: 700;
        letter-spacing: var(--tracking-title);
    }

    .filter {
        width: var(--width-side);
    }

    .chips {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-6);
    }

    .space {
        flex: 1;
    }

    .line {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-6);
    }

    .pick {
        --glyph-size: var(--size-14);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-6);
        height: var(--size-34);
        padding: 0 var(--size-10);
        border-radius: var(--radius-round);
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    @media (hover: hover) {
        .pick:hover {
            background: var(--color-lift);
        }
    }

    @media (pointer: coarse) {
        .pick {
            min-height: var(--size-touch);
        }
    }

    .grid {
        display: grid;
        flex: 1;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        grid-auto-rows: max-content;
        align-content: start;
        gap: var(--size-22) var(--size-20);
        min-height: 0;
        overflow: auto;
        padding: var(--focus-space) var(--focus-space) var(--size-24);
    }

    /* The first card is the large one. */
    .grid > :global(:first-child) {
        grid-column: span 2;
    }

    @container folium (max-width: 899.98px) {
        .grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
        }
    }

    @container folium (max-width: 559.98px) {
        .library {
            gap: var(--size-14);
            padding: var(--size-16) var(--size-20) 0;
        }

        /* A phone has the title above the screen. */
        h1 {
            display: none;
        }

        .filter {
            flex: 1;
            width: auto;
        }

        /* The kinds are one line and the menus another; each scrolls sideways. */
        .chips {
            flex-direction: column;
            flex-wrap: nowrap;
            align-items: stretch;
        }

        .space {
            display: none;
        }

        .line {
            overflow-x: auto;
            scrollbar-width: none;
        }

        .line > :global(*) {
            flex: none;
        }

        .grid {
            gap: var(--size-18) var(--size-14);
        }

        .grid > :global(:not(:first-child)) {
            --height-card: var(--height-card-small);
        }
    }
</style>
