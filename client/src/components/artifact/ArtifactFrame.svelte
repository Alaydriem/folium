<script lang="ts">
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import { untrack } from "svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import type { LoadedPages } from "../../js/app/outside/LoadedPages";
    import { PageHosts } from "../../js/app/artifact/PageHosts";
    import { StorageBridge } from "../../js/app/artifact/StorageBridge";
    import type { StorageTicket } from "../../js/app/artifact/StorageTicket";
    import { RestartOffer } from "../../js/app/RestartOffer";
    import { Api } from "../../js/app/services/Api";
    import type { ArtifactAccess, VersionPlace } from "../../js/bindings";

    interface Props {
        repoId: string;
        path: string;
        mode: "embed" | "tab";
        height?: number;
        // False while the frame is in a hidden tab.
        active?: boolean;
        // What the frame shows now, or null while that is not known.
        onaccess?: (access: ArtifactAccess | null) => void;
        // Where a click that loads a page is kept. Without it each frame asks again.
        pages?: LoadedPages;
        onwaits?: (waits: boolean) => void;
        // Shows the page as one sync holds it. It reads and writes no stored data.
        past?: VersionPlace;
    }
    let {
        repoId,
        path,
        mode,
        height = 600,
        active = true,
        onaccess,
        pages,
        onwaits,
        past,
    }: Props = $props();

    // Inside a note the page is laid out this wide and scaled down to the column, so its own
    // controls stay usable.
    const PAGE_WIDTH = 1400;

    const api = new Api();
    let access = $state<ArtifactAccess | null>(null);
    // The stored data of the page that is shown. None when it cannot be read: the page then
    // has a storage that is not saved, so nothing is written over.
    let stored = $state.raw<{ repo: string; page: string; ticket: StorageTicket } | null>(null);
    let failed = $state(false);
    // What the page asked for: blocked while the setting is off, loaded while it is on.
    let hosts = $state.raw<string[]>([]);
    let root: HTMLDivElement;
    let width = $state(0);
    let scale = $derived(mode === "embed" && width > 0 ? Math.min(1, width / PAGE_WIDTH) : 1);
    let name = $derived(path.slice(path.lastIndexOf("/") + 1));

    // Counts the requests, so a late answer for another page is dropped.
    let latest = 0;
    // The page was dropped while hidden, and loads when it shows.
    let dropped = $state(false);

    // The page that got its click here.
    let clicked = $state("");
    // Such a page must not run, so it gets no frame and nothing asks for its address.
    let waits = $derived(!!access?.ask && clicked !== `${repoId}\n${path}` && !pages?.has(path));

    function run(): void {
        pages?.add(path);
        clicked = `${repoId}\n${path}`;
    }

    $effect(() => {
        const now = waits;
        untrack(() => onwaits?.(now));
    });

    async function load(): Promise<void> {
        const mine = ++latest;
        dropped = false;
        const [repo, page, version] = [repoId, path, past];
        failed = false;
        hosts = [];
        try {
            const answer = version
                ? await api.pastPage(repo, version)
                : await api.artifactAccess(repo, page);
            const ticket = version ? null : await storedData(repo, page, answer.url);
            if (mine !== latest) return;
            stored = ticket && { repo, page, ticket };
            access = answer;
        } catch {
            if (mine !== latest) return;
            failed = true;
            // The error can name a path, so only the repo is logged.
            await warn("an artifact did not open", { repo_id: repoId });
        }
    }

    async function storedData(
        repo: string,
        page: string,
        url: string,
    ): Promise<StorageTicket | null> {
        try {
            return StorageBridge.ticket(url, await api.artifactStorageAll(repo, page));
        } catch {
            await warn("the storage of an artifact was not read", { repo_id: repo });
            return null;
        }
    }

    // Saves what the page writes, for as long as its frame element lives.
    function bridge(data: NonNullable<typeof stored>) {
        return (frame: HTMLIFrameElement) => {
            const taken = new StorageBridge(frame, api, data.repo, data.page, data.ticket);
            return () => taken.close();
        };
    }

    // Listens for the hosts that this frame tells of, and for no other window.
    function listen(open: boolean) {
        return (frame: HTMLIFrameElement) => {
            const kind = open ? "loaded" : "blocked";
            const told = (event: MessageEvent) => {
                if (event.source !== frame.contentWindow) return;
                hosts = PageHosts.with(hosts, kind, event.data);
            };
            window.addEventListener("message", told);
            return () => window.removeEventListener("message", told);
        };
    }

    // The policy and the block of an open page are those of the time it was opened.
    function again(): void {
        access = null;
        // A hidden page has no size, so it must not load now. A late answer is dropped too.
        if (!active) {
            latest += 1;
            dropped = true;
            return;
        }
        void load();
    }

    $effect(() => {
        if (active && dropped) void load();
    });

    $effect(() => {
        window.addEventListener(RestartOffer.CHANGED, again);
        return () => window.removeEventListener(RestartOffer.CHANGED, again);
    });

    $effect(() => {
        const shown = access;
        untrack(() => onaccess?.(shown));
    });

    // Only a press does this. No message of a page changes the setting.
    async function allow(): Promise<void> {
        try {
            const settings = await api.getAppSettings();
            await api.setAppSettings({ ...settings, external_content: true });
            root.dispatchEvent(new CustomEvent(RestartOffer.CHANGED, { bubbles: true }));
        } catch {
            await warn("external content was not allowed", { repo_id: repoId });
        }
    }

    $effect(() => {
        // `load` reads the props before it first waits, so a change of one loads again.
        access = null;
        void load();
    });
</script>

<div
    class="artifact {mode}"
    style:height={mode === "embed" ? `${height}px` : null}
    bind:clientWidth={width}
    bind:this={root}
>
    {#if access && !waits}
        {#if hosts.length > 0}
            <div class="line">
                <span role="status">{PageHosts.line(access.external, access.restart, hosts)}</span>
                {#if !access.external}<PillButton kind="quiet" label="Allow" onclick={allow} />{/if}
            </div>
        {/if}
        <div class="page">
            <!-- A window keeps the name that its frame had when it was made. -->
            {#key stored}
                <!-- Scripts only. With allow-same-origin the page could reach the app. -->
                <iframe
                    {@attach stored && bridge(stored)}
                    {@attach listen(access.external && !access.restart)}
                    name={stored?.ticket.name}
                    title={name}
                    sandbox="allow-scripts"
                    referrerpolicy="no-referrer"
                    src={access.url}
                    style:width="{100 / scale}%"
                    style:height="{100 / scale}%"
                    style:transform="scale({scale})"
                ></iframe>
            {/key}
        </div>
    {:else}
        <div class="closed">
            <span>{name}</span>
            {#if waits}
                <PillButton label="Load" onclick={run} />
            {:else if failed}
                <p role="alert">This page did not open.</p>
                <PillButton label="Try again" onclick={load} />
            {/if}
        </div>
    {/if}
</div>

<style>
    .artifact {
        position: relative;
        display: flex;
        flex-direction: column;
        width: 100%;
        overflow: hidden;
    }

    .line {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: space-between;
        gap: var(--size-12);
        padding: var(--size-4) var(--size-12);
        border-bottom: var(--line-width) solid var(--color-hair);
        color: var(--color-soft);
        font-size: var(--type-13);
        overflow-wrap: anywhere;
    }

    .page {
        position: relative;
        flex: 1;
        min-height: 0;
        overflow: hidden;
    }

    .embed {
        border: var(--line-width) solid var(--color-hair);
        border-radius: var(--radius-panel);
    }

    .tab {
        height: 100%;
    }

    iframe {
        display: block;
        border: 0;
        transform-origin: top left;
    }

    .closed {
        display: flex;
        flex: 1;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--size-12);
        height: 100%;
        color: var(--color-soft);
        font-size: var(--text-ui);
    }

    p {
        margin: 0;
    }
</style>
