<script lang="ts">
    import { untrack } from "svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import SidePanel from "../look/panels/SidePanel.svelte";
    import type { SidePanelView } from "../look/panels/SidePanelView";
    import SyncLine from "../look/rows/SyncLine.svelte";
    import NotebookList from "./NotebookList.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { ShellContext } from "./ShellContext";
    import { SetupText } from "../sync/SetupText";
    import { SyncReason } from "./SyncReason";
    import { TabState } from "./TabState";
    import TreePickBar from "./TreePickBar.svelte";

    interface Props {
        // Called after a file was opened, so that a panel over the page can close.
        onopened?: () => void;
    }
    let { onopened }: Props = $props();

    const services = ShellContext.use();
    const phone = PhoneContext.find();
    const { repos, current, sync, troubles, paused } = services.repos;
    const { jobs } = services.repos.setups;
    const { shown } = services.shown;
    const { trees } = services.tree;
    const tabState = services.tabs.state;

    // The notebook used last, or the first one shown when that one is hidden.
    const repo = $derived(
        $shown.find((entry) => entry.id === $current) ??
            $shown[0] ??
            $repos.find((entry) => entry.id === $current),
    );
    const active = $derived($tabState.tabs.find((entry) => entry.id === $tabState.activeId));
    const target = $derived(TabState.target(active));

    // The age in the sync line goes stale while nothing else changes.
    let now = $state(Date.now());
    $effect(() => {
        const timer = setInterval(() => (now = Date.now()), 30_000);
        return () => clearInterval(timer);
    });

    // All notebooks, hidden ones too.
    const reason = $derived(SyncReason.of($repos, $sync, $troubles, now, $paused));
    // A setup of the notebook in use speaks before the rest.
    const setup = $derived(repo ? SetupText.said($jobs[repo.id], $sync[repo.id]) : null);
    const connecting = $derived(setup === SetupText.CONNECTING);
    // A problem of another notebook is not covered up by the good news.
    const told = $derived(connecting || (!reason.sign && !reason.toSwitch) ? setup : null);

    // The inbox stays chosen until the tab changes. An idea that is opened from the list of
    // several notebooks leaves the list.
    let inbox = $state(false);
    const several = $derived($repos.length > 1);
    $effect(() => {
        void [$tabState.activeId, target?.path];
        untrack(() => {
            const idea =
                several &&
                $shown.some(
                    (one) =>
                        one.id === target?.repoId &&
                        target.path?.startsWith(`${one.settings.inbox_folder}/`),
                );
            if (!idea) inbox = false;
        });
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
    let bring = $state<{ repoId: string; path: string }>();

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
        } else {
            // One tab shows the artifacts or the graph of all notebooks. On a narrow screen
            // the artifacts are those of one.
            const anyRepo = (next.kind === "graph" || !phone?.small) && $repos.length > 1;
            await services.tabs.reveal(next, { anyRepo });
        }
        onopened?.();
    }

    // A notebook whose files are not read may have an Inbox.
    const hasInbox = $derived(
        $shown.some((one) => $trees[one.id]?.paths.has(one.settings.inbox_folder) ?? true),
    );

    function showInbox(): void {
        if (several) {
            for (const one of $shown) {
                if (!$trees[one.id] && !one.missing) void services.tree.load(one.id);
            }
        } else {
            const one = $shown[0];
            if (!one) return;
            const path = one.settings.inbox_folder;
            void services.opened.toggle(one.id, true);
            services.tree.expandTo(one.id, path);
            services.tree.toggle(one.id, path, true);
            bring = { repoId: one.id, path };
        }
        inbox = true;
    }

    // The Sync tab of the notebook with the worst problem, else of the one in use. It has
    // "Sync now" and the history.
    async function openSync(): Promise<void> {
        if (connecting && repo) return setUp();
        const repoId = reason.repoId ?? repo?.id;
        if (reason.toSwitch) await services.openSettings(null, "sync");
        else if (repoId) await services.tabs.reveal({ kind: "sync", repoId });
        onopened?.();
    }

    async function setUp(): Promise<void> {
        if (repo) await services.setUpSync(repo.id);
        onopened?.();
    }

    async function openSettings(): Promise<void> {
        await services.openSettings(null);
        onopened?.();
    }
</script>

{#snippet head()}
    <div class="head">
        <button type="button" class="search" onclick={() => services.search()}>
            <Glyph name="search" color="var(--color-quiet)" />
            <span>Search</span>
        </button>
    </div>
{/snippet}

{#snippet foot()}
    <SyncLine
        state={repo ? (connecting ? "busy" : told ? "done" : reason.line) : null}
        text={told ?? reason.text}
        onsetup={repo && reason.local && !connecting ? setUp : undefined}
        settingsLabel="Settings"
        onopen={repo ? openSync : undefined}
        onsettings={openSettings}
    />
{/snippet}

<SidePanel
    view={repo ? view : null}
    disabled={!repo}
    inbox={hasInbox}
    onview={show}
    {head}
    bar={services.drag?.bar}
    {foot}
>
    {#if !repo}
        <p class="note">Add a notebook to see its files.</p>
    {:else}
        <NotebookList {services} inbox={inbox && several} {bring} {onopened} />
        <TreePickBar compact />
    {/if}
</SidePanel>

<style>
    .head {
        display: flex;
        flex: none;
        width: 100%;
    }

    .search {
        --glyph-size: var(--size-16);
        display: flex;
        flex: 1;
        align-items: center;
        gap: var(--size-10);
        height: var(--size-38);
        padding: 0 var(--size-14);
        border-radius: var(--radius-search);
        background: var(--color-lift);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    @media (hover: hover) {
        .search:hover {
            background: var(--color-hair);
        }
    }

    @media (pointer: coarse) {
        .search {
            height: var(--size-touch);
        }
    }

    .note {
        margin: 0;
        padding: 0 var(--size-9);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }
</style>
