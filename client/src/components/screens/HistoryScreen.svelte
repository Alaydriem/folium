<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import { SyncManager } from "../../js/app/SyncManager";
    import HistoryRow from "../look/panels/HistoryRow.svelte";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { ScreenContext } from "../shell/ScreenContext";
    import { RelativeAge } from "../look/parts/RelativeAge";
    import { ShellContext } from "../shell/ShellContext";
    import { TabLook } from "../shell/TabLook";
    import { HistoryPlaces } from "../sync/HistoryPlaces";
    import { HistoryText } from "../sync/HistoryText";
    import { SyncText } from "../sync/SyncText";
    import { VersionWords } from "../versions/VersionWords";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        shown?: boolean;
    }
    let { repoId, active, shown: onScreen = active }: Props = $props();

    // One commit or a trash can hold thousands of files, so each list shows only its start.
    const FILES = 5;
    const MOST = 200;

    const services = ShellContext.use();
    const repo = untrack(() => repoId);
    const manager = new SyncManager(services.api, services.events, repo, () =>
        services.flushes.flushRepo(repo),
    );
    const { history, trash, busy, failure, loaded } = manager;

    // The tab keeps this place while it shows a change of one of the files.
    const place = `${ScreenContext.use().tabId}\n${repo}`;
    let open = $state<Record<string, boolean>>(HistoryPlaces.opened(place));
    let scroller = $state<HTMLDivElement>();
    let restored = false;
    let now = $state(Date.now());

    onDestroy(() => manager.cleanup());

    $effect(() => {
        if (!onScreen) return;
        now = Date.now();
        untrack(() => void manager.loadHistory());
    });

    // Only a history that is read is long enough to scroll.
    $effect(() => {
        if (restored || !onScreen || !$loaded) return;
        restored = true;
        void tick().then(() => {
            if (scroller) scroller.scrollTop = HistoryPlaces.scroll(place);
        });
    });

    function showAll(entry: string): void {
        open[entry] = true;
        HistoryPlaces.open(place, entry);
    }

    function openChange(entry: string, path: string): void {
        void services.tabs.open({ kind: "change", repoId: repo, path, entry });
    }

    async function bringBack(id: string): Promise<void> {
        const path = await manager.restoreTrash(id);
        if (path) services.overlays.toast.show(`${TabLook.name(path)} is back.`);
    }

    async function restore(entry: string, path: string): Promise<void> {
        if (await manager.restoreVersion(entry, path)) {
            services.overlays.toast.show(`Restored ${TabLook.name(path)}.`);
        }
    }
</script>

<div
    class="history"
    bind:this={scroller}
    onscroll={() => restored && HistoryPlaces.keep(place, scroller!.scrollTop)}
>
    <div class="column">
        <h1>Sync history</h1>
        {#if $failure}<p class="failure" role="alert">{$failure}</p>{/if}
        <section>
            <h2>Deleted files</h2>
            {#if $loaded && $trash.length === 0}
                <p class="quiet">No deleted files. A deleted file stays here for 30 days.</p>
            {/if}
            {#if $trash.length > 0}
                <RowGroup>
                    <ul>
                        {#each $trash.slice(0, MOST) as item (item.id)}
                            <li title={item.path}>
                                <HistoryRow
                                    title={TabLook.name(item.path)}
                                    folder={TabLook.folders(item.path)}
                                    detail="Deleted {RelativeAge.ago(
                                        item.deleted_ms,
                                        now,
                                    )}, {HistoryText.left(item.deleted_ms, now)}"
                                    busy={$busy}
                                    onaction={() => bringBack(item.id)}
                                />
                            </li>
                        {/each}
                    </ul>
                </RowGroup>
            {/if}
            {#if $trash.length > MOST}
                <p class="quiet">And {SyncText.count($trash.length - MOST)} more.</p>
            {/if}
        </section>
        <section>
            <h2>Syncs</h2>
            {#if $loaded && $history.length === 0}
                <p class="quiet">No syncs yet.</p>
            {/if}
            {#each $history as entry (entry.id)}
                {const shown = $derived(entry.files.slice(0, open[entry.id] ? MOST : FILES))}
                <article>
                    <div class="sync">
                        <h3>{entry.message}</h3>
                        <p class="quiet">
                            {VersionWords.when(entry.at_ms, now)}{entry.device
                                ? `, ${entry.device}`
                                : ""},
                            {SyncText.files(entry.files.length)}
                        </p>
                    </div>
                    <RowGroup>
                        <ul>
                            {#each shown as file (file.path)}
                                {const page = $derived(HistoryText.page(file))}
                                <li title={HistoryText.path(file)}>
                                    {#if page}
                                        <HistoryRow
                                            title={TabLook.name(file.path)}
                                            folder={TabLook.folders(file.path)}
                                            detail={HistoryText.change(file)}
                                            onopen={() => openChange(entry.id, file.path)}
                                        >
                                            {#snippet icon()}
                                                <Glyph
                                                    name={page === "note" ? "note" : "artifact"}
                                                    color="var(--color-quiet)"
                                                />
                                            {/snippet}
                                        </HistoryRow>
                                    {:else}
                                        <HistoryRow
                                            title={HistoryText.path(file)}
                                            detail={HistoryText.change(file)}
                                            actionLabel={HistoryText.restore(file)}
                                            busy={$busy}
                                            onaction={() => restore(entry.id, file.path)}
                                        >
                                            {#snippet icon()}
                                                <Glyph name="sync" color="var(--color-quiet)" />
                                            {/snippet}
                                        </HistoryRow>
                                    {/if}
                                </li>
                            {/each}
                        </ul>
                    </RowGroup>
                    {#if entry.files.length > shown.length && !open[entry.id]}
                        <div>
                            <PillButton
                                kind="quiet"
                                label="Show more files"
                                onclick={() => showAll(entry.id)}
                            />
                        </div>
                    {:else if entry.files.length > shown.length}
                        <p class="quiet">
                            And {SyncText.count(entry.files.length - shown.length)} more.
                        </p>
                    {/if}
                </article>
            {/each}
        </section>
    </div>
</div>

<style>
    .history {
        height: 100%;
        overflow: auto;
        padding: var(--size-34) var(--size-30);
    }

    .column {
        display: flex;
        flex-direction: column;
        gap: var(--size-26);
        max-width: var(--width-page);
        margin: 0 auto;
    }

    section,
    article {
        display: flex;
        flex-direction: column;
        gap: var(--size-10);
    }

    article {
        padding-top: var(--size-6);
    }

    .sync {
        padding-left: var(--size-8);
    }

    h1,
    h2,
    h3,
    p {
        margin: 0;
    }

    h1 {
        color: var(--color-ink);
        font-size: var(--type-32);
        font-weight: 700;
        line-height: var(--size-38);
    }

    h2 {
        padding-left: var(--size-8);
        color: var(--color-quiet);
        font-size: var(--type-12);
        font-weight: 400;
        line-height: var(--leading-18);
    }

    h3 {
        color: var(--color-ink);
        font-size: var(--type-14);
        line-height: var(--leading-20);
        overflow-wrap: anywhere;
    }

    ul {
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .quiet {
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .failure {
        color: var(--color-clay);
    }

    @container folium (max-width: 559.98px) {
        .history {
            padding: var(--size-16) var(--inset-phone);
        }

        /* The top bar of a phone names the page. */
        h1 {
            display: none;
        }
    }
</style>
