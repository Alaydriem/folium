<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import { FileActions } from "../../js/app/FileActions";
    import { VersionsManager } from "../../js/app/VersionsManager";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { ScreenContext } from "../shell/ScreenContext";
    import { ShellContext } from "../shell/ShellContext";
    import { TabLook } from "../shell/TabLook";
    import { TabState } from "../shell/TabState";
    import type { TabTarget } from "../shell/TabTarget";
    import VersionList from "../versions/VersionList.svelte";
    import VersionPage from "../versions/VersionPage.svelte";
    import { VersionWords } from "../versions/VersionWords";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        shown?: boolean;
    }
    // The window keys this by repo and path.
    let { repoId, path, active, shown: onScreen = active }: Props = $props();

    // Below this width there is no room for the list beside the version.
    const WIDE = 900;

    const services = ShellContext.use();
    const context = ScreenContext.use();
    const { api, events, tabs, overlays } = services;
    const phone = PhoneContext.find();
    const { mobile } = services.platform;
    const note: TabTarget = untrack(() => ({ kind: "note", repoId, path }));
    const repo = note.repoId;
    const manager = new VersionsManager(
        api,
        events,
        repo,
        note.path!,
        () => services.flushes.flushRepo(repo),
        (message, action) => overlays.toast.show(message, action),
        () => showNote(),
    );
    const { rows, more, cut, loaded, failed, chosen, text, textFailed, busy, device, onlyHere } =
        manager;
    const { repos, paused } = services.repos;

    let width = $state(0);
    let now = $state(Date.now());
    const narrow = $derived(width < WIDE);
    const row = $derived($rows.find((one) => one.key === $chosen));
    // The version lies over the list.
    const over = $derived(narrow && !!row);
    const empty = $derived($loaded && !$failed && $rows.length === 0);
    const keeps = $derived($repos.find((one) => one.id === repo)?.settings.sync_on !== false);
    const syncOff = $derived($paused ? new FileActions(services).syncOff() : []);
    const when = $derived(row ? VersionWords.when(row.atMs, now) : "");

    void manager.start();
    onDestroy(() => manager.cleanup());

    $effect(() => {
        if (!onScreen) return;
        now = Date.now();
        untrack(() => void manager.load());
    });

    // With room beside the list, the newest version shows at once.
    $effect(() => {
        if (narrow || $chosen || $rows.length === 0) return;
        const newest = $rows[0].key;
        untrack(() => void manager.choose(newest));
    });

    // The Back of the phone goes to the list first.
    $effect(() => {
        if (!active || !over) return;
        return untrack(() => phone?.over(() => void manager.choose(null)));
    });

    // After a version is back. Where History was opened from the note, this goes back there, so
    // that Back from the note does not lead to History again.
    async function showNote(): Promise<void> {
        const tab = tabs.activeTab();
        // The person went to the other side meanwhile, which keeps what it shows.
        if (tab && tab.id !== context.tabId) {
            await tabs.exchange(context.tabId, note);
            return;
        }
        const here: TabTarget = { kind: "versions", repoId: repo, path: note.path };
        const from = tab?.history[tab.index - 1] ?? null;
        if (!TabState.same(TabState.target(tab), here) || !TabState.same(from, note)) {
            return tabs.open(note);
        }
        if (!phone?.narrow) return tabs.back();
        // The version that lies over the list would take the Back of the phone.
        await manager.choose(null);
        await tick();
        await phone.back();
    }

    function leave(): void {
        if (phone?.narrow) {
            void phone.back();
            return;
        }
        const tab = tabs.activeTab();
        if (TabState.same(tab?.history[tab.index - 1] ?? null, note)) void tabs.back();
        else void tabs.open(note, { replace: true });
    }

    async function keepVersions(): Promise<void> {
        try {
            await services.repos.change(repo, { sync_on: true });
        } catch {
            overlays.toast.show("Could not change the notebook.");
        }
        await manager.load();
    }
</script>

{#snippet list()}
    <VersionList
        rows={$rows}
        chosen={$chosen}
        ownDevice={$device}
        {mobile}
        {now}
        more={$more}
        cut={$cut}
        onchoose={(key) => void manager.choose(key)}
        onmore={() => void manager.showMore()}
    />
{/snippet}

{#snippet unread()}
    <div class="unread">
        <p role="alert">Could not read the history.</p>
        <PillButton kind="quiet" label="Try again" onclick={() => void manager.load()} />
    </div>
{/snippet}

{#snippet none()}
    <div class="none">
        <Glyph name="clock" color="var(--color-quiet)" />
        <h2>No versions yet.</h2>
        {#if !keeps}
            <p>This notebook keeps no versions.</p>
            <PillButton label="Keep versions" onclick={() => void keepVersions()} />
        {:else if !$paused}
            <p>
                {$onlyHere
                    ? "Folium keeps one after each change."
                    : "Folium keeps one with each sync."}
            </p>
        {/if}
        {#each syncOff as item (item.label)}
            <PillButton kind="quiet" label={item.label} onclick={() => item.pick?.(item)} />
        {/each}
    </div>
{/snippet}

<div class={["versions", { narrow }]} bind:clientWidth={width}>
    {#if narrow}
        <div class="bar" {@attach services.drag?.bar}>
            <PhoneTop
                title={over ? when : "History"}
                onback={over ? () => void manager.choose(null) : leave}
            />
        </div>
        {#if over && row}
            <VersionPage
                {api}
                repoId={repo}
                path={note.path!}
                {row}
                {when}
                device={VersionWords.device(row.device, $device, mobile)}
                {narrow}
                text={$text}
                failed={$textFailed}
                busy={$busy}
                onbringback={() => void manager.bringBack(row.key)}
                onretry={() => void manager.choose(row.key)}
            />
        {:else if $failed}
            {@render unread()}
        {:else if empty}
            {@render none()}
        {:else if $rows.length > 0}
            <div class="scroll">
                <h1>{TabLook.name(path)}</h1>
                <p class="quiet">Bringing back a version makes a new one. Nothing is lost.</p>
                <p class="label">Newest first</p>
                {@render list()}
            </div>
        {/if}
    {:else}
        <div class="main">
            {#if $failed}
                {@render unread()}
            {:else if empty}
                {@render none()}
            {:else if row}
                <VersionPage
                    {api}
                    repoId={repo}
                    path={note.path!}
                    {row}
                    {when}
                    device={VersionWords.device(row.device, $device, mobile)}
                    {narrow}
                    text={$text}
                    failed={$textFailed}
                    busy={$busy}
                    onbringback={() => void manager.bringBack(row.key)}
                    onretry={() => void manager.choose(row.key)}
                />
            {/if}
        </div>
        <aside aria-label="History">
            <div class="top">
                <h2>History</h2>
                <RoundButton aria-label="Close" onclick={leave}>
                    {#snippet icon()}<Glyph name="close" color="currentColor" />{/snippet}
                </RoundButton>
            </div>
            {#if !$failed && $rows.length > 0}
                {@render list()}
                <p class="quiet note">Bringing back a version makes a new one. Nothing is lost.</p>
            {/if}
        </aside>
    {/if}
</div>

<style>
    .versions {
        display: flex;
        width: 100%;
        height: 100%;
        min-height: 0;
    }

    .narrow {
        flex-direction: column;
    }

    .bar {
        display: flex;
        flex: none;
        padding: 0 var(--inset-phone);
    }

    .main {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
    }

    aside {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-10);
        width: var(--width-picker);
        overflow-y: auto;
        padding: var(--size-24) var(--size-16);
        background: var(--color-group);
    }

    .top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 var(--size-4) var(--size-6) var(--size-10);
    }

    h1,
    h2,
    p {
        margin: 0;
    }

    h1 {
        color: var(--color-ink);
        font-size: var(--type-32);
        font-weight: 700;
        line-height: var(--leading-38);
        overflow-wrap: anywhere;
    }

    h2 {
        color: var(--color-ink);
        font-size: var(--type-19);
        line-height: var(--leading-28);
    }

    .scroll {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-10);
        min-height: 0;
        overflow: auto;
        padding: var(--size-16) var(--inset-phone) var(--size-34);
    }

    .quiet,
    .label {
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .label {
        padding-top: var(--size-16);
    }

    .note {
        padding: var(--size-8) var(--size-10);
    }

    .none,
    .unread {
        display: flex;
        flex: 1;
        flex-direction: column;
        align-items: flex-start;
        justify-content: center;
        gap: var(--size-14);
        padding: var(--inset-phone);
    }

    .none {
        --glyph-size: var(--size-26);
    }

    .main .none {
        align-self: center;
    }

    .none h2 {
        font-size: var(--type-21);
    }

    .none p {
        color: var(--color-soft);
        font-size: var(--type-14);
        line-height: var(--leading-20);
    }

    .unread p {
        color: var(--color-clay);
    }
</style>
