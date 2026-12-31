<script lang="ts">
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { OutsideFile } from "../../js/app/outside/OutsideFile";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import TabStrip from "../look/panels/TabStrip.svelte";
    import PageTab from "../look/rows/PageTab.svelte";
    import { RepoDye } from "../repos/RepoDye";
    import { ShellContext } from "./ShellContext";
    import { TabLook } from "./TabLook";
    import { TabState } from "./TabState";

    interface Props {
        sidebarOpen: boolean;
        ontoggle: () => void;
    }
    let { sidebarOpen, ontoggle }: Props = $props();

    const services = ShellContext.use();
    const { tabs, platform } = services;
    const tabState = tabs.state;
    const { repos } = services.repos;
    const FILES = ["note", "code", "artifact", "image", "set"];
    const rowEnds = services.rowEnds;
    const own = $derived($tabState.activeId ? $rowEnds[$tabState.activeId] : undefined);

    const active = $derived($tabState.tabs.find((tab) => tab.id === $tabState.activeId));
    const canBack = $derived(!!active && active.index > 0);
    const canForward = $derived(!!active && active.index < active.history.length - 1);

    const DRAG = "application/x-folium-tab";

    function drag(event: DragEvent, id: string): void {
        event.dataTransfer?.setData(DRAG, id);
    }

    function dragOver(event: DragEvent): void {
        if (event.dataTransfer?.types.includes(DRAG)) event.preventDefault();
    }

    function drop(event: DragEvent, id: string): void {
        const from = event.dataTransfer?.getData(DRAG);
        if (!from) return;
        event.preventDefault();
        void tabs.move(from, id);
    }
</script>

<TabStrip
    {sidebarOpen}
    {canBack}
    {canForward}
    windowButtons={!platform.mac && !platform.mobile}
    mac={platform.mac && !sidebarOpen}
    tabIds={$tabState.tabs.map((tab) => tab.id)}
    active={$tabState.activeId ?? undefined}
    {ontoggle}
    onback={() => tabs.back()}
    onforward={() => tabs.forward()}
    onnew={() => tabs.blank()}
    onclosetab={(id) => tabs.close(id)}
    onminimize={() => services.window.minimize()}
    onmaximize={() => services.window.toggleMaximize()}
    onclosewindow={() => services.window.close()}
>
    {#each $tabState.tabs as tab (tab.id)}
        {const target = $derived(TabState.target(tab))}
        {const notebook = $derived(
            $repos.length > 1 && target && FILES.includes(target.kind)
                ? $repos.find((repo) => repo.id === target.repoId)
                : undefined,
        )}
        <div
            class="slot"
            role="presentation"
            draggable="true"
            ondragstart={(event) => drag(event, tab.id)}
            ondragover={dragOver}
            ondrop={(event) => drop(event, tab.id)}
        >
            <PageTab
                id={tab.id}
                label={TabLook.label(target)}
                selected={tab.id === $tabState.activeId}
                pinned={tab.pinned}
                onunpin={() => tabs.pin(tab.id, false)}
                tabindex={tab.id === $tabState.activeId ? 0 : -1}
                title={notebook
                    ? `${TabLook.label(target)} \u00b7 ${notebook.name}`
                    : TabLook.label(target)}
                dot={target && OutsideFile.is(target.repoId)
                    ? "var(--color-quiet)"
                    : notebook && RepoDye.of(notebook.settings)}
                onselect={() => tabs.select(tab.id)}
                onclose={() => tabs.close(tab.id)}
                onauxclick={(event) => event.button === 1 && void tabs.close(tab.id)}
                oncontextmenu={(event) =>
                    services.overlays.contextMenu.open(
                        event,
                        TabLook.label(target),
                        new MenuBuilder(services).for({ kind: "tab", tabId: tab.id }),
                    )}
            />
        </div>
    {/each}
    {#snippet end()}
        {@render own?.()}
        {#if !sidebarOpen}
            <RoundButton aria-label="Search" onclick={() => services.search()}>
                {#snippet icon()}<Glyph name="search" color="var(--color-quiet)" />{/snippet}
            </RoundButton>
        {/if}
    {/snippet}
</TabStrip>

<style>
    .slot {
        display: flex;
        flex: none;
        min-width: 0;
    }
</style>
