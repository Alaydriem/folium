<script lang="ts">
    import { onDestroy, type Component } from "svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import ArtifactScreen from "../screens/ArtifactScreen.svelte";
    import GraphScreen from "../screens/GraphScreen.svelte";
    import HistoryScreen from "../screens/HistoryScreen.svelte";
    import ImageScreen from "../screens/ImageScreen.svelte";
    import LibraryScreen from "../screens/LibraryScreen.svelte";
    import NoteScreen from "../screens/NoteScreen.svelte";
    import ReposScreen from "../screens/ReposScreen.svelte";
    import SyncScreen from "../screens/SyncScreen.svelte";
    import { ScreenContext } from "./ScreenContext";
    import { ShellContext } from "./ShellContext";
    import StateView from "./StateView.svelte";
    import { TabLook } from "./TabLook";
    import type { TabKind } from "./TabKind";
    import type { TabTarget } from "./TabTarget";

    interface Props {
        tabId: string;
        target: TabTarget;
        active: boolean;
    }
    // The window keys this by tab and target, so neither changes while it lives.
    let { tabId, target, active }: Props = $props();

    const screens: Record<TabKind, Component<{ repoId: string; path: string; active: boolean }>> = {
        note: NoteScreen,
        artifact: ArtifactScreen,
        image: ImageScreen,
        graph: GraphScreen,
        library: LibraryScreen,
        sync: SyncScreen,
        repos: ReposScreen,
        history: HistoryScreen,
    };

    const services = ShellContext.use();
    const context = ScreenContext.provide(
        new ScreenContext(services, () => ({
            tabId,
            repoId: target.repoId,
            path: target.path,
        })),
    );
    onDestroy(() => context.destroy());

    const { busy } = context;
    const { repos } = services.repos;
    const { trees } = services.tree;
    const Screen = $derived(screens[target.kind]);
    const repo = $derived($repos.find((entry) => entry.id === target.repoId));
    const file = $derived(["note", "artifact", "image"].includes(target.kind));
    const tree = $derived($trees[target.repoId]);
    // The tree leaves out what a folder with a dot holds, so it cannot say that such a file
    // is gone.
    const listed = $derived(!(target.path ?? "").split("/").some((part) => part.startsWith(".")));
    const gone = $derived(
        file && listed && !!tree && !tree.failed && !tree.paths.has(target.path ?? "") && !$busy,
    );
    const waiting = $derived(file && !tree);

    // A screen that was shown stays, hidden, so that unsaved work is not lost with the file.
    let mounted = $state(false);
    $effect(() => {
        if (!waiting && !gone && !repo?.missing) mounted = true;
    });
</script>

<div class="screen" hidden={!active}>
    {#if repo?.missing}
        <StateView title="The folder of this repo is gone" message={repo.root}>
            <PillButton
                label="Open Repos"
                onclick={() => services.tabs.open({ kind: "repos", repoId: "" }, { newTab: true })}
            />
        </StateView>
    {:else if gone}
        <StateView
            title="{TabLook.name(target.path ?? '')} is gone"
            message="It was moved or deleted."
        >
            <PillButton label="Search" onclick={() => services.search()}>
                {#snippet icon()}<Glyph name="search" />{/snippet}
            </PillButton>
            <PillButton label="Close tab" kind="quiet" onclick={() => services.tabs.close(tabId)} />
        </StateView>
    {/if}
    {#if mounted}
        <div class="body" hidden={gone || !!repo?.missing}>
            <Screen repoId={target.repoId} path={target.path ?? ""} {active} />
        </div>
    {/if}
</div>

<style>
    .screen,
    .body {
        height: 100%;
        min-height: 0;
    }

    [hidden] {
        display: none;
    }
</style>
