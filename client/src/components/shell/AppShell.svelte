<script lang="ts">
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import { onDestroy, onMount, untrack } from "svelte";
    import { DropGuard } from "../../js/app/files/DropGuard";
    import { OverlayContext } from "../../js/app/overlay/OverlayContext";
    import { NoticePrompt } from "../../js/app/NoticePrompt";
    import { RestartOffer } from "../../js/app/RestartOffer";
    import { AppStore } from "../../js/app/services/AppStore";
    import { Shortcuts } from "../../js/app/Shortcuts";
    import { PhoneBackButton } from "../phone/PhoneBackButton";
    import PhoneBar from "../phone/PhoneBar.svelte";
    import PhoneBottom from "../phone/PhoneBottom.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { PhoneKeyboard } from "../phone/PhoneKeyboard";
    import PhonePages from "../phone/PhonePages.svelte";
    import { PhoneShell } from "../phone/PhoneShell";
    import DesktopFrame from "../look/frames/DesktopFrame.svelte";
    import OverlayHost from "../overlay/OverlayHost.svelte";
    import AuthorStep from "../repos/AuthorStep.svelte";
    import ReposView from "../repos/ReposView.svelte";
    import SearchScreen from "../screens/SearchScreen.svelte";
    import ScreenHost from "./ScreenHost.svelte";
    import FolderLookPicker from "./FolderLookPicker.svelte";
    import type { PickerRequest } from "./PickerRequest";
    import { ShellContext } from "./ShellContext";
    import type { ShellServices } from "./ShellServices";
    import Sidebar from "./Sidebar.svelte";
    import { SideWidth } from "./SideWidth";
    import SyncTroubles from "./SyncTroubles.svelte";
    import StateView from "./StateView.svelte";
    import TabBar from "./TabBar.svelte";
    import { TabState } from "./TabState";

    interface Props {
        services: ShellServices;
    }
    let { services }: Props = $props();

    // Under this width the sidebar lies over the page.
    const NARROW = 900;

    // The window is built once for one set of managers.
    const shell = untrack(() => ShellContext.provide(services));
    const overlays = OverlayContext.provide(shell.overlays);
    const { tabs, tree, repos } = shell;
    const tabState = tabs.state;
    const searches = shell.searches;
    const { repos: list, current, ready, failure } = repos;
    const { trees } = tree;

    const active = $derived($tabState.tabs.find((tab) => tab.id === $tabState.activeId));
    const target = $derived(TabState.target(active));
    // In the order of the tabs: an element that moves in the page loads its frames again.
    const alive = $derived($tabState.tabs.filter((tab) => $tabState.alive.includes(tab.id)));

    let width = $state(0);
    const narrow = $derived(width > 0 && width < NARROW);
    let beside = $state(true);
    let over = $state(false);
    let sideWidth = $state(SideWidth.USUAL);
    const sidebarOpen = $derived(narrow ? over : beside);

    // Under this width the window is a phone.
    const PHONE = 560;
    const phone = $derived(width > 0 && width < PHONE);
    const phoneShell = PhoneContext.provide(new PhoneShell(shell));
    const places = phoneShell.state;
    $effect.pre(() => {
        phoneShell.narrow = phone;
    });
    const { menu, question, panel } = overlays.store;
    const phoneTarget = $derived($places.place.view === "screen" ? $places.place.target : null);
    const backButton = new PhoneBackButton(() => void phoneShell.back());
    $effect(() => {
        const open = !!($menu || $question || $panel);
        const somewhere = $places.canBack || $places.covered || open;
        backButton.take(shell.platform.mobile && phone && somewhere);
    });
    let covered = $state(0);
    let editing = $state(false);
    // The text of a note has moved under the top bar of a phone.
    let scrolled = $state(false);
    // A place that is left loses the keyboard and saves what was typed. This runs before the
    // new place draws, so that the field it focuses keeps the focus.
    const place = $derived($places.place);
    $effect.pre(() => {
        void place;
        untrack(() => {
            if (!phone) return;
            (document.activeElement as HTMLElement | null)?.blur();
            editing = false;
            scrolled = false;
            void shell.flushes.flushAll().catch(() => {});
        });
    });
    $effect(() => {
        if (!phone) return;
        const stop = PhoneKeyboard.watch(
            (inset) => (covered = inset),
            () => {
                const at = window.getSelection()?.anchorNode;
                // The cursor of an empty line is in the line itself, not in a text of it.
                const line = at instanceof Element ? at : at?.parentElement;
                line?.scrollIntoView?.({ block: "nearest" });
            },
        );
        return () => {
            stop();
            covered = 0;
        };
    });

    async function toggleSidebar(): Promise<void> {
        if (narrow) {
            over = !over;
            return;
        }
        beside = !beside;
        const store = await AppStore.load();
        await store.set("sidebar", beside);
        await store.save();
    }

    // The sidebar shows the repo of the tab that is chosen.
    const shownRepo = $derived(target?.repoId ?? "");
    const shownPath = $derived(target?.path ?? "");
    $effect(() => {
        const [repoId, path, loaded] = [shownRepo, shownPath, $ready];
        if (!repoId || !loaded) return;
        untrack(() => {
            void repos.select(repoId);
            if (path) tree.expandTo(repoId, path);
        });
    });

    // The files of the repo that shows and of every repo with a screen are read once.
    $effect(() => {
        const wanted = [$current, ...alive.map((tab) => TabState.target(tab)?.repoId)];
        const loaded = $trees;
        for (const repoId of new Set(wanted)) {
            if (repoId && !loaded[repoId] && $list.some((repo) => repo.id === repoId)) {
                void tree.load(repoId);
            }
        }
    });

    const nameWanted = repos.author.wanted;
    $effect(() => {
        if (!$nameWanted) return;
        untrack(() =>
            overlays.panel.open({
                label: "Your name and email address",
                content: authorStep,
                onclose: () => void repos.author.done(),
            }),
        );
    });

    let asked = 0;
    $effect(() => {
        const count = $searches;
        if (count === asked) return;
        asked = count;
        untrack(() => overlays.panel.open({ label: "Search", content: search, bare: true }));
    });

    const pickers = shell.pickers;
    let picker = $state.raw<PickerRequest | null>(null);

    // The card opens beside the row of the folder.
    function besideRow(path: string): { x: number; y: number } {
        const row = document.querySelector(`[role="tree"] [data-path="${CSS.escape(path)}"]`);
        const box = row?.getBoundingClientRect();
        return { x: (box?.right ?? 0) + 8, y: (box?.top ?? 0) - 6 };
    }

    $effect(() => {
        const request = $pickers;
        if (!request) return;
        untrack(() => {
            pickers.set(null);
            picker = request;
            overlays.panel.open({
                label: "Icon and color",
                point: besideRow(request.path),
                content: folderLook,
            });
        });
    });

    // Saves the open notes, then ends the window as `end` says.
    async function closeWindow(end = () => shell.window.destroy()): Promise<void> {
        try {
            await shell.flushes.flushAll();
        } catch {
            const close = await overlays.confirm.ask({
                title: "Close without saving?",
                body: "Folium could not save a change.",
                action: "Close",
                cancel: "Keep it open",
                danger: true,
            });
            if (!close) return;
        }
        await tabs.saved();
        await end();
    }

    const restarts = new RestartOffer(shell.api, overlays.confirm, () =>
        closeWindow(() => shell.window.restart()),
    );

    const notices = new NoticePrompt(
        shell.platform.mobile,
        shell.api,
        shell.events,
        tabs,
        overlays.confirm,
    );
    const stops: (() => void)[] = [];
    let destroyed = false;

    onMount(async () => {
        const shortcuts = new Shortcuts(shell.platform.mac, {
            close: () => void (active && tabs.close(active.id)),
            reopen: () => void tabs.reopen(),
            blank: () => void tabs.blank(),
            next: () => void tabs.cycle(1),
            previous: () => void tabs.cycle(-1),
            back: () => void tabs.back(),
            forward: () => void tabs.forward(),
            search: () => shell.search(),
        });
        stops.push(shortcuts.attach(window));
        stops.push(DropGuard.attach(window));
        stops.push(restarts.attach(window));
        phoneShell.start();
        try {
            const kept = await (await AppStore.load()).get<boolean>("sidebar");
            beside = kept ?? true;
            sideWidth = await SideWidth.kept();
            await shell.looks.start();
            await shell.graphFolders.start();
            await tree.start();
            await tabs.restore();
            await repos.start();
            if (!shell.platform.mobile) {
                const stop = await shell.window.onCloseRequested(() => closeWindow());
                if (destroyed) stop();
                else stops.push(stop);
            }
            await notices.start(list);
            if (destroyed) notices.stop();
        } catch (error) {
            await warn("the window did not start", { error: String(error) });
        }
    });

    onDestroy(() => {
        destroyed = true;
        phoneShell.stop();
        notices.stop();
        backButton.take(false);
        stops.forEach((stop) => stop());
        tree.cleanup();
        shell.looks.cleanup();
        shell.graphFolders.cleanup();
        repos.cleanup();
    });
</script>

{#snippet authorStep()}
    <AuthorStep setup={repos.author} ondone={() => overlays.panel.close()} />
{/snippet}

{#snippet search()}
    <SearchScreen repoId={$current ?? ""} onclose={() => overlays.panel.close()} />
{/snippet}

{#snippet folderLook()}
    {#if picker}
        <FolderLookPicker services={shell} repoId={picker.repoId} path={picker.path} />
    {/if}
{/snippet}

<svelte:window
    onkeydown={(event) => {
        if (event.key === "Escape" && narrow && over && !event.defaultPrevented) over = false;
    }}
/>

<div class="frame" bind:clientWidth={width} style:bottom="{covered}px">
    {#snippet side()}
        <Sidebar onopened={() => (over = false)} />
    {/snippet}
    {#snippet bar()}
        <TabBar {sidebarOpen} ontoggle={toggleSidebar} />
    {/snippet}
    {#snippet notice()}
        <SyncTroubles typing={phone && (editing || covered > 0)} />
    {/snippet}
    <DesktopFrame
        showSide={sidebarOpen && !phone}
        over={narrow}
        onscrim={() => (over = false)}
        {sideWidth}
        onwidth={(next, done) => {
            sideWidth = next;
            if (done) void SideWidth.keep(next);
        }}
        {side}
        {notice}
        tabs={phone ? undefined : bar}
    >
        {#if phone && phoneTarget}
            <PhoneBar target={phoneTarget} {scrolled} />
        {/if}
        <div
            class="content"
            role="presentation"
            onfocusin={(event) =>
                (editing = !!(event.target as HTMLElement).closest(".cm-content"))}
            onfocusout={() => (editing = false)}
            onscrollcapture={(event) => {
                const part = event.target as HTMLElement;
                if (part.parentElement?.classList.contains("note-page")) {
                    scrolled = part.scrollTop > 40;
                }
            }}
        >
            {#if $failure}
                <StateView title="The list of repos did not open" message={$failure} />
            {:else if !$ready}
                <div></div>
            {:else}
                {#each alive as tab (tab.id)}
                    {const shown = $derived(TabState.target(tab))}
                    {#if shown}
                        {#key `${shown.kind}\n${shown.repoId}\n${shown.path ?? ""}`}
                            <ScreenHost
                                tabId={tab.id}
                                target={shown}
                                active={tab.id === $tabState.activeId}
                            />
                        {/key}
                    {/if}
                {/each}
                {#if !target}
                    {#if $list.length === 0}
                        <ReposView />
                    {:else}
                        <StateView
                            title="Nothing is open"
                            message="Choose a file in the sidebar."
                        />
                    {/if}
                {/if}
                {#if phone && $list.length > 0}
                    <PhonePages />
                {/if}
            {/if}
        </div>
        {#if phone && $ready && $list.length > 0}
            <PhoneBottom target={phoneTarget} {editing} raised={covered > 0} />
        {/if}
    </DesktopFrame>
    <OverlayHost {overlays} />
</div>

<style>
    .frame {
        position: fixed;
        inset: 0;
        container: folium / inline-size;
    }

    /* The window reaches under the status bar of a phone or a tablet. */
    .frame {
        padding-top: var(--inset-top);
        background: var(--color-base);
        color: var(--color-ink);
        font-family: var(--font-writer);
    }

    .content {
        position: relative;
        flex: 1;
        min-height: 0;
        overflow: hidden;
    }
</style>
