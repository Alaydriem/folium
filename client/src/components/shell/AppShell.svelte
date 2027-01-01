<script lang="ts">
    import { derived, get } from "svelte/store";
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import { onDestroy, onMount, untrack } from "svelte";
    import { DropGuard } from "../../js/app/files/DropGuard";
    import { TreeDrag } from "../../js/app/files/TreeDrag";
    import type { MoveRequest } from "../../js/app/files/MoveRequest";
    import { MoveRequests } from "../../js/app/files/MoveRequests";
    import { BackgroundMode } from "../../js/app/BackgroundMode";
    import { OverlayContext } from "../../js/app/overlay/OverlayContext";
    import { NoticePrompt } from "../../js/app/NoticePrompt";
    import { LinkArrival } from "../../js/app/links/LinkArrival";
    import { LinkQuestion } from "../../js/app/links/LinkQuestion";
    import { FileArrival } from "../../js/app/outside/FileArrival";
    import { RestartOffer } from "../../js/app/RestartOffer";
    import { TabManager } from "../../js/app/TabManager";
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
    import { NoteWidth } from "../look/frames/NoteWidth";
    import OverlayHost from "../overlay/OverlayHost.svelte";
    import AuthorStep from "../repos/AuthorStep.svelte";
    import ReposView from "../repos/ReposView.svelte";
    import FolderPicker from "../search/FolderPicker.svelte";
    import SearchScreen from "../screens/SearchScreen.svelte";
    import ScreenHost from "./ScreenHost.svelte";
    import FolderLookPicker from "./FolderLookPicker.svelte";
    import NotebookQuestion from "./NotebookQuestion.svelte";
    import type { PickerRequest } from "./PickerRequest";
    import DragLabel from "./DragLabel.svelte";
    import { ShellContext } from "./ShellContext";
    import type { ShellServices } from "./ShellServices";
    import Sidebar from "./Sidebar.svelte";
    import { SideWidth } from "./SideWidth";
    import SplitDrop from "./SplitDrop.svelte";
    import SplitEdge from "./SplitEdge.svelte";
    import { SplitRoom } from "./SplitRoom";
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
    const openRepos = shell.opened.open;
    const { trees } = tree;
    // The repos of a backup, which take the place of the screens while they show.
    const restoring = repos.waiting.screen;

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
    const picking = phoneShell.picking;
    $effect.pre(() => {
        phoneShell.narrow = phone;
    });
    const { menu, question, panel } = overlays.store;
    const phoneTarget = $derived($places.place.view === "screen" ? $places.place.target : null);
    const backButton = new PhoneBackButton(() => void phoneShell.back());
    $effect(() => {
        const open = !!($menu || $question || $panel);
        const somewhere = $restoring
            ? open || $list.length > 0
            : open || $places.canBack || $places.covered;
        // A wide phone or tablet has the back gesture too, for the picking of cards.
        const wanted = phone || !!$restoring || $picking;
        backButton.take(shell.platform.mobile && wanted && somewhere);
    });
    // The two sides of a split, while the page area shows both.
    let pageRoom = $state(0);
    const pair = $derived(!phone && SplitRoom.fits(pageRoom) ? $tabState.split : null);
    const share = $derived(pair ? SplitRoom.share(pair.share, pageRoom) : SplitRoom.EQUAL);
    const onPage = $derived(TabManager.shownIds({ ...$tabState, split: pair }));
    let movingLine = $state(false);
    // On while the Tab key is down, so that only the focus that it moves chooses a side.
    let tabbed = false;
    // So long after a key in the page, a frame cannot take the side from the person who types.
    const TYPING = 1000;
    let typed = 0;

    function choose(tabId: string): void {
        if (tabId === $tabState.activeId) return;
        if (tabId === pair?.left || tabId === pair?.right) void tabs.select(tabId);
    }

    // The script in the frame of an artifact tells of a press, which does not always give the
    // frame the focus. The page is hostile: all that its message does is choose its own side.
    function pressed(event: MessageEvent): void {
        if (!pair || !event.source || Date.now() - typed < TYPING) return;
        if ((event.data as { folium?: unknown } | null)?.folium !== "press") return;
        const frames = document.querySelectorAll<HTMLIFrameElement>("[data-side] iframe");
        const frame = [...frames].find((one) => one.contentWindow === event.source);
        const tabId = frame?.closest<HTMLElement>("[data-place]")?.dataset.place;
        if (tabId) choose(tabId);
    }

    const rowDragged = TreeDrag.shared.view;

    // How often the page looks which frame has the focus.
    const LOOK = 200;
    let looking: ReturnType<typeof setInterval> | null = null;
    // The frame that had the focus at the last look. It chooses its side one time: a press on
    // the other side can leave the focus where it is.
    let seen: Element | null = null;

    function stopLooking(): void {
        if (looking !== null) clearInterval(looking);
        looking = null;
        seen = null;
    }

    // A press in the frame of an artifact does not reach the page. The window only loses the
    // focus to that frame, and hears nothing when the focus goes on to another frame.
    function lookAtFrame(): void {
        const frame = document.activeElement;
        if (!pair || frame?.tagName !== "IFRAME") return stopLooking();
        const tabId = frame.closest<HTMLElement>("[data-place]")?.dataset.place;
        if (tabId && frame !== seen) choose(tabId);
        seen = frame;
        looking ??= setInterval(lookAtFrame, LOOK);
    }

    function frameTaken(): void {
        tabbed = false;
        seen = null;
        lookAtFrame();
    }

    const split = $derived(!!pair);
    $effect(() => {
        if (split) untrack(lookAtFrame);
        else stopLooking();
    });

    let covered = $state(0);
    let editing = $state(false);
    // A place that is left loses the keyboard and saves what was typed. This runs before the
    // new place draws, so that the field it focuses keeps the focus.
    const place = $derived($places.place);
    $effect.pre(() => {
        void place;
        untrack(() => {
            if (!phone) return;
            (document.activeElement as HTMLElement | null)?.blur();
            editing = false;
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

    // The notebook of the chosen tab is the one used last.
    const shownRepo = $derived(target?.repoId ?? "");
    // The artifacts and the graph of all notebooks belong to none of them.
    const ofAll = $derived(
        (target?.kind === "library" || target?.kind === "graph") && !target.path,
    );
    $effect(() => {
        const [repoId, loaded, all] = [shownRepo, $ready, ofAll];
        if (!loaded) return;
        // The open notebooks and folders stay as the person left them.
        untrack(() => {
            if (!repoId || (all && get(list).length > 1)) return;
            void repos.select(repoId);
        });
    });

    // The files of each open notebook and of every one with a screen are read once. A closed
    // notebook is not read. The phone shows the files of the one used last.
    $effect(() => {
        const open = phone ? [$current] : $openRepos;
        const wanted = [...open, ...alive.map((tab) => TabState.target(tab)?.repoId)];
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

    // A file that Files points at is shown: in the sidebar, or on a phone in the list.
    const { marked } = tree;
    $effect(() => {
        const mark = $marked;
        if (!mark) return;
        untrack(() => {
            if (!phone) {
                if (!sidebarOpen) void toggleSidebar();
                return;
            }
            phoneShell.showFile(mark.repoId, mark.path);
        });
    });

    const pickers = shell.pickers;
    let picker = $state.raw<PickerRequest | null>(null);

    // The card opens beside the row of the folder.
    function besideRow(repoId: string, path: string): { x: number; y: number } {
        const row = document.querySelector(
            `[role="tree"][data-repo="${CSS.escape(repoId)}"] [data-path="${CSS.escape(path)}"]`,
        );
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
                point: besideRow(request.repoId, request.path),
                content: folderLook,
            });
        });
    });

    const moves = MoveRequests.shared.open;
    let moving = $state.raw<MoveRequest | null>(null);

    $effect(() => {
        const request = $moves;
        if (!request) return;
        untrack(() => {
            moving = request;
            overlays.panel.open({
                label: "Move to...",
                content: moveWindow,
                width: "var(--width-move)",
                page: true,
                onclose: () => MoveRequests.shared.close(request),
            });
        });
    });

    const background = new BackgroundMode(
        shell.api,
        shell.window,
        overlays.confirm,
        shell.flushes,
        tabs,
        shell.platform.mac,
    );

    const restarts = new RestartOffer(shell.api, overlays.confirm, () =>
        background.end(() => shell.window.restart()),
    );

    // The question about notices waits for the screen of a backup, for a setup that runs, and
    // while the page of a setup is in front.
    const noAsking = derived(
        [restoring, repos.setups.jobs, tabs.state, places, phoneShell.small],
        ([screen, jobs, , { place }, small]) => {
            const front = small
                ? place.view === "screen"
                    ? place.target
                    : null
                : TabState.target(tabs.activeTab());
            return (
                !!screen ||
                Object.values(jobs).some((job) => !job.outcome) ||
                front?.kind === "setup"
            );
        },
    );
    const notices = new NoticePrompt(
        shell.platform.mobile,
        shell.api,
        shell.events,
        tabs,
        overlays.confirm,
    );
    const linkQuestion = new LinkQuestion(
        overlays.panel,
        overlays.store.question,
        () => whichNotebook,
    );
    const linked = linkQuestion.asked;
    const arrivals = new LinkArrival(
        shell.api,
        shell.events,
        tabs,
        overlays.store,
        overlays.toast,
        linkQuestion,
    );
    shell.arrivals.set(arrivals);
    const files = new FileArrival(shell.api, shell.events, tabs, overlays.store, overlays.toast);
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
            // Before the notes are read, so that an early close and Quit are taken too.
            // Without them the window still has to start.
            if (!shell.platform.mobile) {
                await takeTheEnd().catch((error) =>
                    warn("the ways to end were not set up", { error: String(error) }),
                );
            }
            void shell.lost
                .again()
                .catch((error) =>
                    warn("the unsaved texts were not offered", { error: String(error) }),
                );
            const kept = await (await AppStore.load()).get<boolean>("sidebar");
            beside = kept ?? true;
            // Read before the first note is drawn, so that no note changes its width.
            [sideWidth] = await Promise.all([SideWidth.kept(), NoteWidth.kept()]);
            await shell.looks.start();
            await shell.graphFolders.start();
            await tree.start();
            await tabs.restore();
            await repos.start();
            await notices.start(list, noAsking);
            if (destroyed) notices.stop();
            await arrivals.start();
            await files.start();
        } catch (error) {
            await warn("the window did not start", { error: String(error) });
        }
    });

    // The ways in which the window and Folium are asked to end.
    async function takeTheEnd(): Promise<void> {
        const taken = await Promise.all([
            shell.window.onCloseRequested(() => background.close()),
            shell.events.onQuitRequested((number) => {
                // Said first, before any question: a page that does not say it is taken for dead.
                void shell.api.quitTaken(number);
                void background.quit();
            }),
            // The computer ends the session and waits for this answer, and for no question.
            shell.events.onSaveRequested((round) => {
                void shell.flushes
                    .flushAll()
                    .catch(() => {})
                    .finally(() => shell.api.savedForEnd(round));
            }),
            shell.events.onAnotherStarted((name) => void background.anotherStarted(name)),
        ]);
        for (const stop of taken) {
            if (destroyed) stop();
            else stops.push(stop);
        }
        await shell.api.listensForQuit();
    }

    onDestroy(() => {
        destroyed = true;
        stopLooking();
        // The next window must not open with what this one was asked.
        if ($moves) MoveRequests.shared.close($moves);
        phoneShell.stop();
        notices.stop();
        arrivals.stop();
        files.stop();
        shell.arrivals.set(null);
        backButton.take(false);
        stops.forEach((stop) => stop());
        tree.cleanup();
        shell.looks.cleanup();
        shell.graphFolders.cleanup();
        repos.cleanup();
    });
</script>

{#snippet nothing()}
    {#if $list.length === 0}
        <ReposView />
    {:else}
        <StateView title="Nothing is open" message="Choose a file in the sidebar." />
    {/if}
{/snippet}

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

{#snippet whichNotebook()}
    {#if $linked}
        <NotebookQuestion
            question={$linked}
            repos={$list}
            onchoose={(place) => linkQuestion.choose(place)}
            oncancel={() => linkQuestion.close()}
        />
    {/if}
{/snippet}

{#snippet moveWindow()}
    {#if moving}
        {#key moving}
            <FolderPicker request={moving} />
        {/key}
    {/if}
{/snippet}

<svelte:window
    onblur={frameTaken}
    onmessage={pressed}
    onkeydowncapture={(event) => {
        tabbed = event.key === "Tab";
        typed = Date.now();
    }}
    onkeyupcapture={() => (tabbed = false)}
    onpointerdowncapture={() => (tabbed = false)}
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
        dragging={!!$rowDragged}
        {sideWidth}
        onwidth={(next, done) => {
            sideWidth = next;
            if (done) void SideWidth.keep(next);
        }}
        {side}
        {notice}
        tabs={phone ? undefined : bar}
    >
        {#if phone && phoneTarget && !$restoring}
            <PhoneBar target={phoneTarget} />
        {/if}
        <div
            class={["content", { split: pair, moving: movingLine }]}
            role="presentation"
            style:--split-share={share}
            style:--split-gap="{SplitRoom.GAP}px"
            bind:clientWidth={pageRoom}
            onfocusin={(event) =>
                (editing = !!(event.target as HTMLElement).closest(".cm-content"))}
            onfocusout={() => (editing = false)}
        >
            {#if $failure}
                <StateView title="The list of notebooks did not open" message={$failure} />
            {:else if !$ready}
                <div></div>
            {:else if $restoring}
                <ReposView />
            {:else}
                {#each alive as tab (tab.id)}
                    {const at = $derived(TabState.target(tab))}
                    {const side = $derived(
                        tab.id === pair?.left ? "left" : tab.id === pair?.right ? "right" : null,
                    )}
                    {const used = $derived(tab.id === $tabState.activeId)}
                    <!-- Every screen has this box, with a split or without one, so that no
                         screen moves in the page. It has a shape only as a side. -->
                    <div
                        class={["place", side, { used: side && used }]}
                        role="presentation"
                        data-place={tab.id}
                        data-side={side}
                        onpointerdowncapture={() => choose(tab.id)}
                        ondropcapture={() => choose(tab.id)}
                        onfocusincapture={() => tabbed && choose(tab.id)}
                    >
                        {#if at}
                            {#key [at.kind, at.repoId, at.path, at.entry, at.side].join("\n")}
                                <ScreenHost
                                    tabId={tab.id}
                                    target={at}
                                    active={used}
                                    shown={onPage.includes(tab.id)}
                                />
                            {/key}
                        {:else if side}
                            {@render nothing()}
                        {/if}
                    </div>
                {/each}
                {#if pair}
                    <SplitEdge
                        {share}
                        room={pageRoom}
                        onshare={(next, done) => tabs.share(next, done)}
                        bind:moving={movingLine}
                    />
                {:else if !target}
                    {@render nothing()}
                {/if}
                {#if !phone && SplitRoom.fits(pageRoom)}
                    <SplitDrop onopened={() => (over = false)} />
                {/if}
                {#if phone && $list.length > 0}
                    <PhonePages />
                {/if}
            {/if}
        </div>
        {#if phone && $ready && $list.length > 0 && !$picking && !$restoring}
            <PhoneBottom target={phoneTarget} {editing} raised={covered > 0} />
        {/if}
    </DesktopFrame>
    <OverlayHost {overlays} />
    <DragLabel />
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

    .place {
        display: contents;
    }

    /* The base shows between the two sides. */
    .content.split {
        background: var(--color-base);
    }

    /* Both sides have the border, so that the sign of the side in use moves nothing. */
    .place.left,
    .place.right {
        position: absolute;
        top: 0;
        bottom: 0;
        display: block;
        box-sizing: border-box;
        overflow: hidden;
        border: var(--size-1) solid transparent;
        border-radius: var(--radius-pane);
        background: var(--color-surface);
    }

    .place.left {
        left: 0;
        width: calc((100% - var(--split-gap)) * var(--split-share));
    }

    .place.right {
        left: calc((100% - var(--split-gap)) * var(--split-share) + var(--split-gap));
        right: 0;
    }

    .place.used {
        border-color: var(--color-accent);
    }

    /* A frame of an artifact would take the pointer away from the line. */
    .content.moving {
        cursor: col-resize;
        user-select: none;
    }

    .content.moving :global(iframe) {
        pointer-events: none;
    }
</style>
