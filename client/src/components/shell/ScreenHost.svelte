<script lang="ts">
    import { onDestroy, untrack, type Component } from "svelte";
    import { OutsideFile } from "../../js/app/outside/OutsideFile";
    import { OutsideTab } from "../../js/app/outside/OutsideTab";
    import { PageLoads } from "../../js/app/outside/PageLoads";
    import { readable } from "svelte/store";
    import { PhoneContext } from "../phone/PhoneContext";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import ArtifactScreen from "../screens/ArtifactScreen.svelte";
    import ChangeScreen from "../screens/ChangeScreen.svelte";
    import CodeScreen from "../screens/CodeScreen.svelte";
    import GraphScreen from "../screens/GraphScreen.svelte";
    import HistoryScreen from "../screens/HistoryScreen.svelte";
    import ImageScreen from "../screens/ImageScreen.svelte";
    import LibraryScreen from "../screens/LibraryScreen.svelte";
    import NoteScreen from "../screens/NoteScreen.svelte";
    import ReposScreen from "../screens/ReposScreen.svelte";
    import SetScreen from "../screens/SetScreen.svelte";
    import SetupScreen from "../screens/SetupScreen.svelte";
    import SyncScreen from "../screens/SyncScreen.svelte";
    import VersionsScreen from "../screens/VersionsScreen.svelte";
    import { ScreenContext } from "./ScreenContext";
    import { ShellContext } from "./ShellContext";
    import StateView from "./StateView.svelte";
    import { TabLook } from "./TabLook";
    import type { TabKind } from "./TabKind";
    import type { TabTarget } from "./TabTarget";

    interface Props {
        tabId: string;
        target: TabTarget;
        // In use: it takes keys and requests.
        active: boolean;
        // On screen: it draws, loads, and does not count as left. Without it, the same as
        // `active`.
        shown?: boolean;
    }
    // The window keys this by all of the target but its `set`, which is the one that can change
    // while it lives.
    let { tabId, target, active, shown: onScreen = active }: Props = $props();

    type ScreenProps = {
        repoId: string;
        path: string;
        active: boolean;
        shown: boolean;
        set?: string;
        entry?: string;
        side?: "before" | "after";
    };
    const screens: Record<TabKind, Component<ScreenProps>> = {
        note: NoteScreen,
        code: CodeScreen,
        artifact: ArtifactScreen,
        image: ImageScreen,
        graph: GraphScreen,
        library: LibraryScreen,
        set: SetScreen,
        sync: SyncScreen,
        setup: SetupScreen,
        repos: ReposScreen,
        history: HistoryScreen,
        versions: VersionsScreen,
        change: ChangeScreen,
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

    // A file in no notebook has no tree. It is asked for itself.
    const outside = untrack(() =>
        OutsideFile.is(target.repoId)
            ? new OutsideTab(services.api, services.events, target.repoId, target.path ?? "")
            : null,
    );
    context.outside = outside;
    context.pages = untrack(() =>
        outside ? PageLoads.of(services.tabs).forTab(tabId, target.repoId) : undefined,
    );
    const info = outside?.info ?? readable(null);
    void outside?.start();
    onDestroy(() => outside?.stop());

    const { busy } = context;
    const { repos } = services.repos;
    const { trees } = services.tree;
    const Screen = $derived(screens[target.kind]);
    const repo = $derived($repos.find((entry) => entry.id === target.repoId));
    const file = $derived(["note", "code", "artifact", "image", "versions"].includes(target.kind));
    const tree = $derived($trees[target.repoId]);
    // The tree leaves out what a folder with a dot holds, so it cannot say that such a file
    // is gone.
    const listed = $derived(!(target.path ?? "").split("/").some((part) => part.startsWith(".")));
    const gone = $derived(
        outside
            ? !!$info?.gone && !$busy
            : file &&
                  listed &&
                  !!tree &&
                  !tree.failed &&
                  !tree.paths.has(target.path ?? "") &&
                  !$busy,
    );
    // Folium has no folder for such a file, which says nothing about the file.
    const unknown = $derived(!!outside && !!$info?.unknown && !$busy);
    const waiting = $derived(outside ? !$info : file && !tree);
    const phone = PhoneContext.find();
    const small = phone?.small ?? readable(false);
    // The library and the graph of several notebooks name a missing folder themselves, and
    // show the others.
    const ofAll = $derived(
        (target.kind === "library" && !$small) || (target.kind === "graph" && !target.path),
    );
    const missing = $derived(!!repo?.missing && !(ofAll && $repos.length > 1));
    // These have their Back arrow in their screen, which does not show when the file is gone.
    const lost = $derived(
        ["code", "artifact", "image", "set", "versions", "change"].includes(target.kind) &&
            (gone || missing),
    );

    // A screen that was shown stays, hidden, so that unsaved work is not lost with the file.
    let mounted = $state(false);
    $effect(() => {
        if (!waiting && !gone && !unknown && !missing) mounted = true;
    });

    let host = $state<HTMLDivElement>();
    // A side that is no longer in use stays on screen, so the browser leaves the keys in it.
    $effect(() => {
        if (active) return;
        untrack(() => {
            const focused = document.activeElement;
            if (focused instanceof HTMLElement && host?.contains(focused)) focused.blur();
        });
    });
</script>

<div class={["screen", { lost }]} hidden={!onScreen} bind:this={host}>
    {#if lost}
        <div class="way-back" {@attach services.drag?.bar}>
            <PhoneTop title={TabLook.name(target.path ?? "")} onback={() => void phone?.back()} />
        </div>
    {/if}
    {#if missing && repo}
        <StateView title="The folder of this notebook is gone" message={repo.root}>
            <PillButton label="Notebook settings" onclick={() => services.openSettings(repo.id)} />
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
    {:else if unknown}
        <StateView
            title={TabLook.name(target.path ?? "")}
            message="Folium does not know the folder of this file any more. Open it again from its folder."
        >
            <PillButton label="Close tab" kind="quiet" onclick={() => services.tabs.close(tabId)} />
        </StateView>
    {/if}
    {#if mounted}
        <div class="body" hidden={gone || unknown || missing}>
            <Screen
                repoId={target.repoId}
                path={target.path ?? ""}
                set={target.set}
                entry={target.entry}
                side={target.side}
                {active}
                shown={onScreen}
            />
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

    .way-back {
        display: none;
    }

    @container folium (max-width: 559.98px) {
        .lost:not([hidden]) {
            display: flex;
            flex-direction: column;
        }

        .way-back {
            display: flex;
            flex: none;
            padding: 0 var(--inset-phone);
        }

        .lost > :global(.state) {
            flex: 1;
            min-height: 0;
        }
    }
</style>
