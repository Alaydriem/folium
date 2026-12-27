<script lang="ts">
    import { MENU_DIVIDER, type MenuEntry } from "../../js/app/overlay/Menu";
    import PillButton from "../look/parts/PillButton.svelte";
    import SidePanel from "../look/panels/SidePanel.svelte";
    import type { SidePanelView } from "../look/panels/SidePanelView";
    import RepoHead from "../look/rows/RepoHead.svelte";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import SyncLine from "../look/rows/SyncLine.svelte";
    import { SyncLook } from "../look/parts/SyncLook";
    import FileTree from "./FileTree.svelte";
    import PinnedList from "./PinnedList.svelte";
    import { RepoMark } from "./RepoMark";
    import { ShellContext } from "./ShellContext";
    import { SideSync } from "./SideSync";
    import { TabState } from "./TabState";

    interface Props {
        // Called after a file was opened, so that a panel over the page can close.
        onopened?: () => void;
    }
    let { onopened }: Props = $props();

    const services = ShellContext.use();
    const { repos, current, sync } = services.repos;
    const { trees } = services.tree;
    const tabState = services.tabs.state;

    const repo = $derived($repos.find((entry) => entry.id === $current));
    const tree = $derived(repo ? $trees[repo.id] : undefined);
    const active = $derived($tabState.tabs.find((entry) => entry.id === $tabState.activeId));
    const target = $derived(TabState.target(active));
    const syncState = $derived(repo ? ($sync[repo.id] ?? { kind: "Off" as const }) : null);

    // The age in the sync line goes stale while nothing else changes.
    let now = $state(Date.now());
    $effect(() => {
        const timer = setInterval(() => (now = Date.now()), 30_000);
        return () => clearInterval(timer);
    });

    // The inbox stays chosen until the tab changes.
    let inbox = $state(false);
    $effect(() => {
        void [$tabState.activeId, target?.path, $current];
        inbox = false;
    });
    const view = $derived<SidePanelView>(
        inbox
            ? "inbox"
            : target?.kind === "library"
              ? "artifacts"
              : target?.kind === "graph"
                ? "graph"
                : "files",
    );

    // The note tab that was chosen last, which Files goes back to.
    let lastNote = "";
    $effect(() => {
        if (target?.kind === "note") lastNote = active!.id;
    });

    // A folder that the file list brings into view.
    let bring = $state<{ path: string }>();

    async function show(id: SidePanelView, event: MouseEvent): Promise<void> {
        if (!repo) return;
        if (id === "inbox") return showInbox();
        inbox = false;
        if (id === "files") {
            if (target?.kind === "note") return;
            const notes = $tabState.tabs.filter((tab) => TabState.target(tab)?.kind === "note");
            const back = notes.find((tab) => tab.id === lastNote) ?? notes.at(-1);
            if (back) await services.tabs.select(back.id);
            return;
        }
        const next = { kind: id === "graph" ? "graph" : "library", repoId: repo.id } as const;
        if (event.ctrlKey || event.metaKey) {
            await services.tabs.open(next, { newTab: true, copy: true });
        } else await services.tabs.reveal(next);
        onopened?.();
    }

    const hasInbox = $derived(!!repo && !!tree?.paths.has(repo.settings.inbox_folder));

    function showInbox(): void {
        const path = repo!.settings.inbox_folder;
        services.tree.expandTo(repo!.id, path);
        services.tree.toggle(repo!.id, path, true);
        bring = { path };
        inbox = true;
    }

    async function manage(kind: "repos" | "sync"): Promise<void> {
        const repoId = kind === "sync" ? (repo?.id ?? "") : "";
        await services.tabs.reveal({ kind, repoId });
        onopened?.();
    }

    function switchRepo(event: MouseEvent): void {
        const entries: MenuEntry[] = $repos.map((entry) => ({
            label: entry.name,
            icon: "repo",
            on: entry.id === $current,
            pick: () => void services.repos.select(entry.id),
        }));
        if (entries.length) entries.push(MENU_DIVIDER);
        entries.push({ label: "All repos", icon: "settings", pick: () => void manage("repos") });
        // The menu gives the focus back to its button. After a click that would leave a frame
        // around the name as soon as any key is pressed, so only the keyboard keeps it.
        const button = event.currentTarget as HTMLElement;
        const clicked = event.detail > 0;
        services.overlays.contextMenu.open(event, "Repos", entries, {
            onclose: () => clicked && button.blur(),
        });
    }
</script>

{#snippet head()}
    <RepoHead
        name={repo?.name ?? "No repo"}
        onswitch={switchRepo}
        onsearch={() => services.search()}
    />
{/snippet}

{#snippet foot()}
    <SyncLine
        state={syncState ? SideSync.of(syncState) : null}
        text={syncState ? new SyncLook(syncState, now).label : ""}
        settingsLabel="Repos and settings"
        onopen={syncState ? () => manage("sync") : undefined}
        onsettings={() => manage("repos")}
    />
{/snippet}

<SidePanel view={repo ? view : null} disabled={!repo} inbox={hasInbox} onview={show} {head} {foot}>
    {#if !repo}
        <p class="note">Add a repo to see its files.</p>
    {:else if repo.missing}
        <p class="note">The folder of this repo is gone.</p>
    {:else if tree?.failed}
        <p class="note">Folium cannot read this folder.</p>
        <PillButton kind="quiet" label="Try again" onclick={() => services.tree.load(repo.id)} />
    {:else if tree}
        {#key repo.id}
            {#if tree.entries.length === 0}
                <p class="note">This repo has no files yet.</p>
            {:else}
                <PinnedList {services} repoId={repo.id} {onopened} />
                <SectionLabel text="Notes" inset />
            {/if}
            <!-- An empty list takes files too. -->
            <FileTree {services} repoId={repo.id} {onopened} {bring} />
        {/key}
    {/if}
</SidePanel>

<style>
    .note {
        margin: 0;
        padding: 0 var(--size-9);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }
</style>
