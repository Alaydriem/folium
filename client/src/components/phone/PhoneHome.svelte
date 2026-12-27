<script lang="ts">
    import { TreeManager } from "../../js/app/TreeManager";
    import { SyncLook } from "../look/parts/SyncLook";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RepoHead from "../look/rows/RepoHead.svelte";
    import SyncLine from "../look/rows/SyncLine.svelte";
    import { RepoMark } from "../shell/RepoMark";
    import { RowMark } from "../shell/RowMark";
    import { ShellContext } from "../shell/ShellContext";
    import { SideSync } from "../shell/SideSync";
    import { PhoneContext } from "./PhoneContext";
    import PhoneEntries from "./PhoneEntries.svelte";
    import PhoneRepos from "./PhoneRepos.svelte";

    const services = ShellContext.use();
    const phone = PhoneContext.find()!;
    const { repos, current, sync } = services.repos;
    const { trees } = services.tree;
    const { looks } = services.looks;

    const repo = $derived($repos.find((entry) => entry.id === $current));
    const tree = $derived(repo ? $trees[repo.id] : undefined);
    const look = $derived(repo ? $looks[repo.id] : undefined);
    const syncState = $derived(repo ? ($sync[repo.id] ?? { kind: "Off" as const }) : null);
    const top = $derived(TreeManager.lines(tree?.entries ?? [], []).map((line) => line.entry));
    // A pin of a file that is gone shows nothing. It comes back with the file.
    const pinned = $derived.by(() => {
        const byPath = new Map(tree?.entries.map((entry) => [entry.path, entry]));
        return (look?.pins ?? []).flatMap((path) => byPath.get(path) ?? []);
    });

    // The age in the sync line goes stale while nothing else changes.
    let now = $state(Date.now());
    $effect(() => {
        const timer = setInterval(() => (now = Date.now()), 30_000);
        return () => clearInterval(timer);
    });

    let choosing = $state(false);
    // The way back closes the list of repos first.
    $effect(() => {
        if (choosing) return phone.over(() => (choosing = false));
    });
</script>

<section class="home" aria-label="Files">
    <div class="head">
        <RepoHead
            name={repo?.name ?? "No repo"}
            onswitch={() => (choosing = true)}
            onsearch={() => services.search()}
        />
    </div>
    <div class="content">
        {#if syncState && repo}
            <SyncLine
                state={SideSync.of(syncState)}
                text={new SyncLook(syncState, now).label}
                settings={false}
                onopen={() => services.tabs.reveal({ kind: "sync", repoId: repo.id })}
            />
        {/if}
        {#if repo?.missing}
            <p class="note">The folder of this repo is gone.</p>
        {:else if repo && tree?.failed}
            <p class="note">Folium cannot read this folder.</p>
            <PillButton
                kind="quiet"
                label="Try again"
                onclick={() => services.tree.load(repo.id)}
            />
        {:else if tree && tree.entries.length === 0}
            <p class="note">This repo has no files yet.</p>
        {:else if repo && tree}
            {#if pinned.length > 0}
                <RowGroup label="Pinned">
                    <PhoneEntries
                        repoId={repo.id}
                        entries={pinned}
                        detail={() => ""}
                        mark={(entry) => RowMark.pinned(entry.kind, look!.folderOf(entry.path))}
                    />
                </RowGroup>
            {/if}
            <RowGroup label="Notes">
                <PhoneEntries
                    repoId={repo.id}
                    entries={top}
                    detail={(entry) =>
                        entry.kind !== "Folder"
                            ? ""
                            : entry.ignored
                              ? "ignored"
                              : String(entry.note_count || "")}
                    mark={(entry) =>
                        entry.kind === "Folder"
                            ? RowMark.folder(
                                  look?.folderOf(entry.path) ?? { icon: null, color: null },
                              )
                            : RowMark.file(entry.kind)}
                />
            </RowGroup>
        {/if}
    </div>
</section>

{#if choosing}
    <PhoneRepos onclose={() => (choosing = false)} />
{/if}

<style>
    .home {
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--color-surface);
    }

    .head {
        flex: none;
        padding: 0 var(--size-18);
    }

    .content {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-20);
        min-height: 0;
        padding: var(--size-12) var(--size-18) var(--size-24);
        overflow-y: auto;
    }

    .note {
        margin: 0;
        padding: 0 var(--size-8);
        color: var(--color-quiet);
        font-size: var(--type-14);
        line-height: var(--leading-22);
    }
</style>
