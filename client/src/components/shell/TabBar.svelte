<script lang="ts">
    import { onDestroy } from "svelte";
    import type { Attachment } from "svelte/attachments";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { MenuTarget } from "../../js/app/overlay/MenuTarget";
    import { OutsideFile } from "../../js/app/outside/OutsideFile";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import TabStrip from "../look/panels/TabStrip.svelte";
    import PageTab from "../look/rows/PageTab.svelte";
    import { RepoDye } from "../repos/RepoDye";
    import { ShellContext } from "./ShellContext";
    import { TabDrag } from "./TabDrag";
    import { TabLift } from "./TabLift";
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

    const DRAG = TabDrag.TYPE;

    // Tabs are draggable only once a mouse is on one: a held finger or pen on a draggable tab
    // starts a drag of the system, which takes the pointer away.
    let mouse = $state(false);
    let lifted = $state<string | null>(null);

    function pointed(event: PointerEvent): void {
        mouse = event.pointerType === "mouse";
    }

    // One attachment for each tab: a new one would drop a lifted tab when the tab changes.
    const menuTargets = new Map<string, Attachment<HTMLElement>>();

    function menu(tabId: string): Attachment<HTMLElement> {
        const kept = menuTargets.get(tabId);
        if (kept) return kept;
        const label = () =>
            TabLook.label(TabState.target($tabState.tabs.find((tab) => tab.id === tabId)));
        const target = MenuTarget.attach({
            get title() {
                return label();
            },
            entries: () => new MenuBuilder(services).for({ kind: "tab", tabId }),
            overlays: services.overlays,
            lift: new TabLift(tabId, tabs, (id) => (lifted = id)),
        });
        // Not on the close button. And not as an attachment of the tab itself, which a change
        // of the tab would set up again, and so drop a lifted tab.
        const attach: Attachment<HTMLElement> = (slot) =>
            target(slot.querySelector<HTMLElement>('[role="tab"]')!);
        menuTargets.set(tabId, attach);
        return attach;
    }

    function drag(event: DragEvent, id: string): void {
        event.dataTransfer?.setData(DRAG, id);
        TabDrag.shared.start(id);
    }

    // The row can go away in the middle of a drag, and then hears nothing of its end.
    onDestroy(() => TabDrag.shared.end());

    function dragOver(event: DragEvent): void {
        if (event.dataTransfer?.types.includes(DRAG)) event.preventDefault();
    }

    function drop(event: DragEvent, id: string): void {
        const from = event.dataTransfer?.getData(DRAG);
        if (!from) return;
        event.preventDefault();
        TabDrag.shared.end();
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
            class={["slot", { lifted: lifted === tab.id }]}
            role="presentation"
            data-tab-slot={tab.id}
            draggable={mouse ? "true" : "false"}
            {@attach menu(tab.id)}
            onpointerenter={pointed}
            onpointerdown={pointed}
            ondragstart={(event) => drag(event, tab.id)}
            ondragend={() => TabDrag.shared.end()}
            ondragover={dragOver}
            ondrop={(event) => drop(event, tab.id)}
        >
            <PageTab
                id={tab.id}
                label={TabLook.label(target)}
                selected={tab.id === $tabState.activeId}
                pinned={tab.pinned}
                side={tab.id === $tabState.split?.left
                    ? "left"
                    : tab.id === $tabState.split?.right
                      ? "right"
                      : undefined}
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
        /* An iPad would show its own menu for a held finger. */
        -webkit-touch-callout: none;
    }

    .lifted {
        border-radius: var(--radius-row);
        background: var(--color-hair);
    }
</style>
