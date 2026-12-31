<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import type { Attachment } from "svelte/attachments";
    import { readable } from "svelte/store";
    import { FileActions } from "../../js/app/FileActions";
    import { LibraryManager } from "../../js/app/LibraryManager";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { MENU_DIVIDER, type MenuEntry } from "../../js/app/overlay/Menu";
    import { MenuTarget } from "../../js/app/overlay/MenuTarget";
    import { QuickSearch } from "../../js/app/search/QuickSearch";
    import type { ArtifactItem, TreeEntry } from "../../js/bindings";
    import ArtifactFrame from "../artifact/ArtifactFrame.svelte";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import { EntryLook } from "../look/parts/EntryLook";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import Preview from "../look/parts/Preview.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { ArtifactSets } from "../library/ArtifactSets";
    import { PageChange } from "../library/PageChange";
    import { SetPlaces } from "../library/SetPlaces";
    import SetTile from "../library/SetTile.svelte";
    import { StandIn } from "../library/StandIn";
    import { PhoneContext } from "../phone/PhoneContext";
    import { PhoneMenus } from "../phone/PhoneMenus";
    import { ShellContext } from "../shell/ShellContext";
    import StateView from "../shell/StateView.svelte";
    import { TabLook } from "../shell/TabLook";
    import { TargetKinds } from "../shell/TargetKinds";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        shown?: boolean;
    }
    let { repoId, path, active, shown: onScreen = active }: Props = $props();

    const services = ShellContext.use();
    const phone = PhoneContext.find();
    const small = phone?.small ?? readable(false);
    // The window keys a screen by its target, so neither changes while it lives.
    const repo = untrack(() => repoId);
    const folder = untrack(() => path);
    const key = SetPlaces.key(repo, folder);
    const manager = new LibraryManager(services.api, repo);
    const builder = new MenuBuilder(services);
    const actions = new FileActions(services);
    const { items, state: listState } = manager;
    const { looks } = services.looks;
    const queries = SetPlaces.queries;
    // "Copy link" reads the names of the repo.
    void services.tree.load(repo);

    const name = folder.slice(folder.lastIndexOf("/") + 1);
    const place = TabLook.folders(folder);
    const look = $derived($looks[repo]);
    const set = $derived(look?.setOf(folder) ?? null);
    const unmarked = $derived(!!look && !set);
    const files = $derived(ArtifactSets.inside($items, folder));
    // Renamed or deleted outside Folium, the folder keeps its mark and holds nothing.
    const empty = $derived(!unmarked && $listState === "ready" && files.length === 0);
    const { trees } = services.tree;
    const contents = $derived(ArtifactSets.page(folder, files));
    const cover = $derived(ArtifactSets.cover(folder, files, set?.cover ?? null));
    const count = $derived(`${files.length} ${files.length === 1 ? "file" : "files"}`);
    const query = $derived($queries[key] ?? "");
    const finder = new QuickSearch(services.api, {
        repo_ids: [repo],
        folder,
        kinds: ["Artifact"],
        fields: ["Title", "Folder"],
        from_path: null,
        limit: 0,
        moving: [],
    });
    const found = finder.keys;
    $effect(() => {
        const words = query;
        untrack(() => void finder.ask(words));
    });

    // A large picture as cover is asked for here: its tile may be far down.
    const coverWanted = $derived(
        cover?.kind === "Image" && cover.waits && !cover.preview ? cover.path : null,
    );
    const coverChanged = $derived(cover?.modified_ms);
    $effect(() => {
        void coverChanged;
        const wanted = coverWanted;
        if (onScreen && wanted) untrack(() => manager.wanted(wanted));
    });

    // A new number makes the frame of the cover load again.
    let version = $state(0);
    let stale = $state(false);
    $effect(() => {
        if (onScreen && stale) {
            stale = false;
            version += 1;
        }
    });
    let unlisten: (() => void) | null = null;
    let gone = false;
    void manager.load();
    void services.events
        .onRepoChanged((changed) => {
            if (changed.repo_id !== repo) return;
            if (cover && PageChange.affects(cover.path, changed.paths)) stale = true;
            void manager.changed(changed.paths);
            if (changed.paths.some((path) => !path.endsWith(".md"))) void finder.again();
        })
        .then((stop) => {
            if (gone) stop();
            else unlisten = stop;
        });
    let unlistenTaken: (() => void) | null = null;
    void services.events
        .onPreviewTaken((taken) => manager.taken(taken))
        .then((stop) => {
            if (gone) stop();
            else unlistenTaken = stop;
        });
    onDestroy(() => {
        gone = true;
        unlisten?.();
        unlistenTaken?.();
        manager.cleanup();
        finder.cleanup();
    });

    let body = $state<HTMLDivElement>();

    function matches(file: ArtifactItem): boolean {
        return $found?.has(`${repo}\n${file.path}`) ?? false;
    }

    // Back to where the person was, or for a new search to the first file that it found.
    $effect(() => {
        if (!onScreen || !body || $listState !== "ready" || !set) return;
        void $found;
        void tick().then(() => {
            const kept = SetPlaces.scroll(key);
            if (kept !== undefined) body!.scrollTop = kept;
            else body!.querySelector("[data-match]")?.scrollIntoView?.({ block: "nearest" });
        });
    });

    async function open(file: ArtifactItem): Promise<void> {
        const kind = TargetKinds.of(file.kind);
        // A PDF opens in the app of the system.
        if (!kind) {
            try {
                await services.api.openExternal(repo, file.path);
            } catch {
                services.overlays.toast.show(`Could not open ${TabLook.name(file.path)}.`);
            }
            return;
        }
        // In this tab, also when another one shows the file.
        await services.tabs.open(
            { kind, repoId: repo, path: file.path, set: folder },
            { copy: true },
        );
    }

    function entryOf(at: string, kind: TreeEntry["kind"]): TreeEntry {
        return {
            path: at,
            name: at.slice(at.lastIndexOf("/") + 1),
            kind,
            modified_ms: 0,
            note_count: 0,
            ignored: false,
        };
    }

    function menuOf(entry: TreeEntry): MenuEntry[] {
        return $small ? new PhoneMenus(services).entry(repo, entry) : builder.entry(repo, entry);
    }

    function firstAsCover(): MenuEntry[] {
        if (!set?.cover) return [];
        return [
            {
                label: "Use the first file as cover",
                icon: "image",
                pick: () => void actions.chooseSetCover(repo, folder, null),
            },
        ];
    }

    // One attachment for each path: a new one would close the open menu on every refresh.
    const menus = new Map<string, Attachment<HTMLElement>>();

    function menu(file: ArtifactItem): Attachment<HTMLElement> {
        const kept = menus.get(file.path);
        if (kept) return kept;
        const attach = MenuTarget.attach({
            title: TabLook.name(file.path),
            detail: TabLook.folders(file.path),
            kind: EntryLook.icon(file.kind),
            entries: () => [
                ...menuOf(entryOf(file.path, file.kind)),
                MENU_DIVIDER,
                {
                    label: "Use as cover",
                    icon: "image" as const,
                    pick: () => void actions.chooseSetCover(repo, folder, file.path),
                },
                ...firstAsCover(),
            ],
            overlays: services.overlays,
        });
        menus.set(file.path, attach);
        return attach;
    }

    function more(event: MouseEvent): void {
        const first = firstAsCover();
        services.overlays.contextMenu.open(event, name, [
            ...menuOf(entryOf(folder, "Folder")),
            ...(first.length > 0 ? [MENU_DIVIDER, ...first] : []),
        ]);
    }

    // The library at the folder, or at the nearest folder above it that is still there.
    function library(): void {
        const known = $trees[repo]?.paths;
        let at = folder;
        while (at && known && !known.has(at)) at = at.slice(0, Math.max(0, at.lastIndexOf("/")));
        // The library of a hidden notebook is not the one that another tab may show.
        void services.tabs.open(
            { kind: "library", repoId: repo, path: at || undefined },
            { copy: !services.shown.isShown(repo) },
        );
    }
</script>

{#snippet tiles(list: ArtifactItem[])}
    <div class="tiles">
        {#each list as file (file.path)}
            <SetTile
                item={file}
                match={matches(file)}
                menu={menu(file)}
                onwanted={(at) => manager.wanted(at)}
                onunwanted={(at) => manager.unwanted(at)}
                onopen={open}
            />
        {/each}
    </div>
{/snippet}

<div class="set-screen">
    {#if $small}
        <div class="top" {@attach services.drag?.bar}>
            <PhoneTop
                title={name}
                line={unmarked || empty ? place : [place, count].filter(Boolean).join(" · ")}
                cut="start"
                onback={() => void phone?.back()}
                onmore={unmarked || empty ? undefined : more}
            />
        </div>
    {/if}
    {#if unmarked || empty}
        <StateView
            title={unmarked
                ? "This folder is no longer shown as one artifact."
                : "This folder is gone or empty."}
        >
            <PillButton label="Open the library" onclick={library} />
        </StateView>
    {:else if $listState === "failed"}
        <StateView title="The files did not open">
            <PillButton label="Try again" kind="quiet" onclick={() => manager.load()} />
        </StateView>
    {:else}
        <div class="body" bind:this={body} onscroll={() => SetPlaces.keep(key, body!.scrollTop)}>
            {#if !$small}
                <header>
                    <div class="names">
                        {#if place}<span class="place">{place.replaceAll("/", " / ")}</span>{/if}
                        <h1>{name}</h1>
                    </div>
                    <span class="count">{count}</span>
                    <RoundButton aria-label="More for {name}" aria-haspopup="menu" onclick={more}>
                        {#snippet icon()}<Glyph name="more" />{/snippet}
                    </RoundButton>
                </header>
            {/if}
            {#if cover}
                <div class="cover">
                    {#if cover.kind === "Artifact"}
                        {#key `${cover.path}\n${version}`}
                            <ArtifactFrame
                                repoId={repo}
                                path={cover.path}
                                mode="tab"
                                active={onScreen}
                            />
                        {/key}
                    {:else if cover.kind === "Image" && cover.preview}
                        <img src={cover.preview} alt={TabLook.name(cover.path)} />
                    {:else if !cover.waits}
                        <Preview kind={StandIn.of(cover)} />
                    {/if}
                </div>
            {/if}
            {#if contents.top.length > 0}{@render tiles(contents.top)}{/if}
            {#each contents.groups as group (group.path)}
                <section
                    role="group"
                    aria-label="{group.label}, {group.files.length} {group.files.length === 1
                        ? 'file'
                        : 'files'}"
                >
                    <h2>
                        <Glyph name="folder" color="var(--color-quiet)" />
                        <span>{group.label}</span>
                        <span class="count">{group.files.length}</span>
                    </h2>
                    {@render tiles(group.files)}
                </section>
            {/each}
        </div>
    {/if}
</div>

<style>
    .set-screen {
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--color-surface);
    }

    .top {
        flex: none;
        padding: 0 var(--inset-phone);
    }

    .set-screen > :global(.state) {
        flex: 1;
        min-height: 0;
    }

    .body {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-22);
        min-height: 0;
        overflow-y: auto;
        padding: var(--size-34) var(--size-40) max(var(--size-24), var(--inset-bottom));
    }

    header {
        display: flex;
        align-items: center;
        gap: var(--size-12);
    }

    .names {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
    }

    .place,
    .count {
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    h1 {
        margin: 0;
        overflow-wrap: anywhere;
        color: var(--color-ink);
        font-size: var(--type-32);
        font-weight: 700;
        line-height: var(--size-38);
        letter-spacing: var(--tracking-head);
    }

    .cover {
        --preview-height: 100%;
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        height: var(--size-300);
        overflow: hidden;
        border-radius: var(--radius-card);
        background: var(--color-base);
    }

    .cover img {
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
    }

    section {
        display: flex;
        flex-direction: column;
        gap: var(--size-10);
    }

    h2 {
        --glyph-size: var(--size-14);
        display: flex;
        align-items: center;
        gap: var(--size-8);
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    h2 .count {
        font-weight: 400;
    }

    .tiles {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(var(--size-88), 1fr));
        gap: var(--size-12) var(--size-10);
    }

    @container folium (max-width: 559.98px) {
        .body {
            gap: var(--size-18);
            padding: var(--size-12) var(--inset-phone) max(var(--size-24), var(--inset-bottom));
        }

        .cover {
            height: var(--size-200);
        }
    }
</style>
