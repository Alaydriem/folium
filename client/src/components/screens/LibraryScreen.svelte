<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import { derived, get, readable, writable } from "svelte/store";
    import { FileActions } from "../../js/app/FileActions";
    import { LibraryManager } from "../../js/app/LibraryManager";
    import { LibraryShelf } from "../../js/app/LibraryShelf";
    import { MoveRequests } from "../../js/app/files/MoveRequests";
    import { ViewChoice } from "../../js/app/ViewChoice";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { Menu, MENU_DIVIDER, type MenuEntry } from "../../js/app/overlay/Menu";
    import type { ShelfEntry } from "../../js/app/ShelfEntry";
    import type { ArtifactItem, Repo, TreeEntry } from "../../js/bindings";
    import RepoPicker from "../look/panels/RepoPicker.svelte";
    import { RepoDye } from "../repos/RepoDye";
    import Chip from "../look/parts/Chip.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { MenuGlyph } from "../overlay/MenuGlyph";
    import LibraryCard from "../library/LibraryCard.svelte";
    import type { ArtifactSet } from "../library/ArtifactSet";
    import type { CardMeasures } from "../library/CardMeasures";
    import type { HeldSelection } from "../library/HeldSelection";
    import { CardWindow } from "../library/CardWindow";
    import { ArtifactSets } from "../library/ArtifactSets";
    import SetCard from "../library/SetCard.svelte";
    import { SetPlaces } from "../library/SetPlaces";
    import type { LibraryEntry } from "../library/LibraryEntry";
    import type { LibraryView } from "../library/LibraryView";
    import { LibraryFolders } from "../library/LibraryFolders";
    import { LinkingNotes } from "../library/LinkingNotes";
    import { Selection } from "../library/Selection";
    import SelectionBar from "../library/SelectionBar.svelte";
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
    // The notebook of the tab.
    const repo = untrack(() => repoId);
    const builder = new MenuBuilder(services);
    const phone = PhoneContext.find();
    const small = phone?.small ?? readable(false);
    const { repos } = services.repos;
    const { shown: visible } = services.shown;
    const { looks } = services.looks;
    const { trees } = services.tree;

    // A tab of a hidden notebook shows that notebook, for as long as it alone is chosen.
    const extra = writable(untrack(() => (services.shown.isShown(repo) ? "" : repo)));
    // By id: for a moment the shown ones can still be those of the list before.
    const pool = derived([repos, visible, extra], ([$repos, $visible, $extra]) => {
        const ids = new Set([$extra, ...$visible.map((entry) => entry.id)]);
        return $repos.filter((entry) => ids.has(entry.id));
    });
    const choice = new ViewChoice(pool);
    // A library that was opened for a folder shows that folder of its notebook.
    untrack(() => (path || get(extra)) && choice.only(repo));
    const inView = choice.chosen;
    const shelf = new LibraryShelf(pool, inView, (id) => new LibraryManager(services.api, id));
    untrack(() => path && shelf.showFolder(path, repo));
    const { shown, view, state: listState, rows, failed, counts, any, code } = shelf;
    onDestroy(
        choice.chosen.subscribe((list) => {
            // An empty list is one that is not read yet.
            const id = get(extra);
            if (id && list.length > 0 && !(list.length === 1 && list[0].id === id)) {
                extra.set("");
            }
        }),
    );

    // Each look is asked for once, not again each time that of another notebook comes.
    const asked = new Set<string>();
    $effect(() => {
        for (const { id, missing } of $pool) {
            const sets = $looks[id]?.sets;
            if (!$looks[id] && !missing && !asked.has(id)) {
                asked.add(id);
                untrack(() => void services.looks.load(id));
            }
            untrack(() => shelf.showSets(id, sets));
        }
    });

    // "Copy link" reads the names of a notebook.
    async function readTree(id: string): Promise<void> {
        if (!$trees[id]) await services.tree.load(id);
    }
    $effect(() => {
        const [first, second] = $inView;
        if (first && !second && !first.missing) untrack(() => void readTree(first.id));
    });

    const sorts: { id: LibraryView["sort"]; label: string }[] = [
        { id: "changed", label: "Last changed" },
        { id: "name", label: "Name" },
    ];
    const kinds: { id: LibraryView["kind"]; label: string }[] = [
        { id: "all", label: "All" },
        { id: "Artifact", label: "Pages" },
        { id: "Image", label: "Pictures" },
        { id: "Text", label: "Code" },
        { id: "Pdf", label: "Documents" },
    ];
    const offered = $derived(kinds.filter((kind) => kind.id !== "Text" || $code));
    // With the last code file gone, its filter goes too.
    $effect(() => {
        if ($listState === "ready" && $view.kind === "Text" && !$code) {
            untrack(() => shelf.showKind("all"));
        }
    });
    const sortLabel = $derived(sorts.find((entry) => entry.id === $view.sort)!.label);
    const folderLabel = $derived($view.folder ? LibraryFolders.place($view.folder) : "All folders");
    // A screen reader hears the whole place, also where the button has a part of it.
    const fullPlace = $derived(
        $view.folder && $view.folder !== LibraryFolders.ATTACHMENTS
            ? $view.folder.split("/").join(" / ")
            : undefined,
    );
    // A narrow screen has room for the last folder alone.
    const lastFolder = $derived(fullPlace && $view.folder.split("/").at(-1));
    const inViewWords = $derived.by(() => {
        const names = $inView.map((entry) => entry.name);
        if (names.length > 3) return `${names.length} notebooks`;
        const last = names.pop() ?? "";
        return names.length > 0 ? `${names.join(", ")} and ${last}` : last;
    });
    // Empty with one notebook in view: its cards do not name it.
    const named = $derived(
        new Map(
            ($inView.length > 1 ? $inView : []).map((entry) => [
                entry.id,
                {
                    name: entry.name,
                    color: RepoDye.of(entry.settings),
                    icon: RepoDye.icon(entry.settings),
                },
            ]),
        ),
    );
    const allHidden = $derived($repos.length > 0 && $pool.length === 0);
    const allGone = $derived($inView.length > 0 && $inView.every((entry) => entry.missing));
    // Grows when a note of a notebook changes, so the cards read again which notes use
    // their files.
    let notes = $state<Record<string, number>>({});

    // Only the cards near the screen are in the page.
    let measures = $state.raw<CardMeasures>({
        columns: 0,
        rowHeight: 0,
        firstRowHeight: 0,
        gap: 0,
        top: 0,
        height: 0,
    });
    const slice = $derived(
        CardWindow.of(
            $shown.length,
            measures.columns,
            measures.rowHeight,
            measures.firstRowHeight,
            measures.gap,
            measures.top,
            measures.height,
        ),
    );
    const near = $derived($shown.slice(slice.from, slice.to));
    let scroller = $state<HTMLElement>();
    const watch = CardWindow.watch((now) => (measures = now));

    // Another filter, order, folder or choice of notebooks starts at the top.
    const viewed = $derived($inView.map((entry) => entry.id).join("\n"));
    $effect(() => {
        void $view;
        void viewed;
        untrack(() => {
            if (scroller) scroller.scrollTop = 0;
            measures = { ...measures, top: 0 };
        });
    });

    // A card with the focus can leave the page by a scroll. The focus then goes to a card on
    // the screen, so that the keys still work in the list.
    $effect.pre(() => {
        void near;
        const list = scroller;
        if (!list?.contains(document.activeElement)) return;
        void tick().then(() => {
            if (list.contains(document.activeElement)) return;
            const at = untrack(() => CardWindow.first(measures) - slice.from);
            const cards = list.querySelectorAll<HTMLElement>(".artifact-card");
            (cards[at] ?? cards[0])?.focus({ preventScroll: true });
        });
    });

    const actions = new FileActions(services);
    // It holds the key of each picked card.
    const selection = new Selection();
    const { picked } = selection;
    // Started with the button: the mode then stays also while nothing is picked.
    let selecting = $state(false);
    const picking = $derived(selecting || $picked.size > 0);
    const { menu: openMenu, question, panel } = services.overlays.store;

    // What a filter, a folder or a sync takes out of the list is no longer picked.
    $effect(() => {
        const listed = $shown.map((card) => card.key);
        if ($listState === "ready") untrack(() => selection.keep(listed));
    });

    // True while a move or a delete of several runs. The selection then stays as it is, and
    // nothing else starts.
    let busy = $state(false);
    // Grows when the way back is used while busy, so that it is taken again.
    let backs = $state(0);

    function endPicking(): void {
        selecting = false;
        selection.clear();
    }

    // On a phone or a tablet the way back ends the picking, and the bar at the bottom of a
    // narrow page makes room.
    $effect(() => {
        void backs;
        if (!picking || !active || !($small || services.platform.mobile) || !phone) return;
        return untrack(() =>
            phone.selecting(() => {
                if (busy) backs += 1;
                else endPicking();
            }),
        );
    });

    // The picked cards of each notebook in the order of the list, as entries of its tree.
    const groups = $derived.by(() => {
        const found = new Map<string, LibraryEntry[]>();
        for (const { key, repoId, entry } of $shown) {
            if (!$picked.has(key)) continue;
            const list = found.get(repoId);
            if (list) list.push(entry);
            else found.set(repoId, [entry]);
        }
        return [...found].map(([repoId, items]) => ({
            repoId,
            sets: items.filter((item) => ArtifactSets.isSet(item)),
            entries: Selection.outermost(
                items.map((item) =>
                    cardEntry(item.path, ArtifactSets.isSet(item) ? "Folder" : item.kind),
                ),
            ),
        }));
    });
    const count = $derived(groups.reduce((sum, group) => sum + group.entries.length, 0));
    const chosenSets = $derived(groups.flatMap((group) => group.sets));
    // Folders belong to one notebook, so files of two cannot move together.
    const blocked = $derived(groups.length > 1 ? "Move works in one notebook" : "");

    const keysShown = () => $shown.map((card) => card.key);

    // A click picks while something is picked, or with Ctrl or Shift. A key that works a
    // card with nothing picked opens it, also with Ctrl.
    function picks(key: string, event: MouseEvent): boolean {
        if (busy) return true;
        const pointer = event.detail > 0;
        const command = services.platform.mac ? event.metaKey : event.ctrlKey;
        const mark = !!(event.target as Element).closest(".mark");
        if (pointer && event.shiftKey) selection.extend(keysShown(), key);
        else if (mark || picking || (pointer && command)) selection.toggle(key);
        else return false;
        return true;
    }

    // The action says whether it changed a file. The mode of the button ends then.
    async function run(action: () => Promise<boolean>): Promise<void> {
        if (busy) return;
        busy = true;
        try {
            if ((await action()) && selecting) endPicking();
        } finally {
            busy = false;
        }
    }

    const held = (id: string): HeldSelection => ({
        shown: () => !gone && onScreen,
        paths: () =>
            groups.find((group) => group.repoId === id)?.entries.map((entry) => entry.path) ?? [],
    });

    const deletePicked = () =>
        run(() =>
            actions.deleteAcross(
                groups.map(({ repoId, entries }) => ({ repoId, entries, held: held(repoId) })),
            ),
        );

    // The picking stays as it is from the opening of the window until the move has ended.
    function movePicked(): void {
        if (groups.length !== 1) return;
        const [{ repoId, entries }] = groups;
        void run(
            () =>
                new Promise<boolean>((done) =>
                    MoveRequests.shared.ask({ repoId, entries, held: held(repoId), done }),
                ),
        );
    }

    // Another filter, order or folder can drop cards from the selection.
    function filter(change: () => void): void {
        if (!busy) change();
    }

    let screen = $state<HTMLElement>();
    function keys(event: KeyboardEvent): void {
        if (!active || event.defaultPrevented || $openMenu || $question || $panel) return;
        const at = event.target as HTMLElement;
        if (at !== document.body && !screen?.contains(at)) return;
        if (at.closest("input, textarea, [contenteditable=true]")) return;
        const command = services.platform.mac ? event.metaKey : event.ctrlKey;
        let action: () => void;
        if (command && event.key.toLowerCase() === "a") action = () => selection.all(keysShown());
        else if (picking && event.key === "Escape") action = endPicking;
        else if (picking && !command && event.key === "Delete") action = () => void deletePicked();
        else return;
        event.preventDefault();
        if (!busy) action();
    }

    // The menu of a card has the line that picks it or drops it, after those for the links.
    // On a picked card with others picked, "Move to..." and "Delete" are for all of them.
    function cardLines(entries: MenuEntry[], key: string): MenuEntry[] {
        const dropping = $picked.has(key);
        const select: MenuEntry = {
            label: dropping ? "Deselect" : "Select",
            icon: "select",
            hint: `${services.platform.mac ? "Cmd" : "Ctrl"}+click`,
            pick: () => filter(() => selection.toggle(key)),
        };
        // In the mode of the button also one picked card goes the way of the bar, which ends it.
        const several = dropping && (count > 1 || selecting);
        const lines = entries.map((one) => {
            if (!several || !Menu.isItem(one)) return one;
            if (one.label === "Delete") return { ...one, pick: () => void deletePicked() };
            if (one.label !== "Move to...") return one;
            const hint = blocked ? "One notebook only" : one.hint;
            return { ...one, hint, disabled: blocked !== "", pick: movePicked };
        });
        let link = lines.findIndex((one) => Menu.isItem(one) && one.label === "Copy link");
        // The two lines for links stay together.
        const next = lines[link + 1];
        if (link >= 0 && next && Menu.isItem(next) && next.label === "Copy link for other apps") {
            link += 1;
        }
        const all =
            link < 0
                ? [select, MENU_DIVIDER, ...lines]
                : [...lines.slice(0, link + 1), select, ...lines.slice(link + 1)];
        return $small ? PhoneMenus.trim(all) : all;
    }

    // The menu of the folder of a set, which also leads to that folder in Files.
    function setLines(
        id: string,
        entry: TreeEntry,
        key: string,
    ): MenuEntry[] | Promise<MenuEntry[]> {
        // No wait for a tree that is read, so that the menu opens at once.
        if (!$trees[id]) return readTree(id).then(() => setLines(id, entry, key));
        const lines = builder.entry(id, entry);
        const move = lines.findIndex((one) => Menu.isItem(one) && one.label === "Move to...");
        lines.splice(move + 1, 0, ...builder.openFolder(id, entry.path));
        return cardLines(lines, key);
    }

    let unlisten: (() => void) | null = null;
    let unheard: (() => void) | null = null;
    let gone = false;
    void services.events
        .onPreviewTaken((taken) => shelf.taken(taken))
        .then((stop) => {
            if (gone) stop();
            else unheard = stop;
        });
    void services.events
        .onRepoChanged(({ repo_id, paths }) => {
            if (paths.some((path) => path.endsWith(".md"))) {
                notes[repo_id] = (notes[repo_id] ?? 0) + 1;
            }
            void shelf.changed(repo_id, paths);
        })
        .then((stop) => {
            if (gone) stop();
            else unlisten = stop;
        });
    onDestroy(() => {
        gone = true;
        unlisten?.();
        unheard?.();
        shelf.cleanup();
    });

    async function open(id: string, path: string, kind: ArtifactItem["kind"]): Promise<void> {
        // A PDF opens in the app of the system.
        if (kind === "Pdf") {
            try {
                await services.api.openExternal(id, path);
            } catch {
                services.overlays.toast.show(`Could not open ${TabLook.name(path)}.`);
            }
            return;
        }
        const target = TargetKinds.of(kind);
        if (target) await services.tabs.open({ kind: target, repoId: id, path }, { newTab: true });
    }

    // The menu of a card opens at the pointer, or beside the card for the menu keys. Its other
    // keys do what the menu names.
    async function cardMenu(
        event: MouseEvent | KeyboardEvent,
        id: string,
        entry: TreeEntry,
        title: string,
        entries: () => MenuEntry[] | Promise<MenuEntry[]>,
    ): Promise<void> {
        if (busy) return event.preventDefault();
        if (event instanceof KeyboardEvent && event.key !== "ContextMenu") {
            if (!(event.key === "F10" && event.shiftKey)) {
                // With cards picked, Delete is for all of them.
                if (picking && event.key === "Delete") return;
                builder.key(event, id, entry);
                return;
            }
        }
        event.preventDefault();
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const at =
            event instanceof MouseEvent && event.clientX
                ? { clientX: event.clientX, clientY: event.clientY }
                : { clientX: box.left, clientY: box.top + box.height / 2 };
        const list = await entries();
        services.overlays.contextMenu.open(new MouseEvent("contextmenu", at), title, list);
    }

    function cardEntry(path: string, kind: TreeEntry["kind"]): TreeEntry {
        const name = path.slice(path.lastIndexOf("/") + 1);
        return { path, name, kind, modified_ms: 0, note_count: 0, ignored: false };
    }

    async function linked(id: string, entry: TreeEntry, key: string): Promise<MenuEntry[]> {
        const linking = await LinkingNotes.of(services.api, id, entry.path);
        if (!$trees[id]) await readTree(id);
        const entries = cardLines(builder.entry(id, entry), key);
        if (linking.length > 0) entries.push(MENU_DIVIDER);
        for (const note of linking) {
            entries.push({
                label: `Linked from ${TabLook.name(note)}`,
                icon: "note",
                pick: () =>
                    void services.tabs.open(
                        { kind: "note", repoId: id, path: note },
                        { newTab: true },
                    ),
            });
        }
        return entries;
    }

    function menu(event: MouseEvent | KeyboardEvent, card: ShelfEntry, item: ArtifactItem): void {
        const entry = cardEntry(item.path, item.kind);
        void cardMenu(event, card.repoId, entry, TabLook.name(item.path), () =>
            linked(card.repoId, entry, card.key),
        );
    }

    function openSet(id: string, set: ArtifactSet): void {
        SetPlaces.open(id, set.path, $view.query);
        void services.tabs.open({ kind: "set", repoId: id, path: set.path }, { newTab: true });
    }

    // The menu of the folder of the set.
    function setMenu(event: MouseEvent | KeyboardEvent, card: ShelfEntry, set: ArtifactSet): void {
        const entry = cardEntry(set.path, "Folder");
        void cardMenu(event, card.repoId, entry, set.name, () =>
            setLines(card.repoId, entry, card.key),
        );
    }

    function order(event: MouseEvent): void {
        const entries: MenuEntry[] = sorts.map((entry) => ({
            label: entry.label,
            icon: "clock" as const,
            on: entry.id === $view.sort,
            pick: () => filter(() => shelf.sortBy(entry.id)),
        }));
        services.overlays.contextMenu.open(event, "Order", entries);
    }

    function folders(event: MouseEvent): void {
        const lines = derived([rows, view], ([all, seen]): MenuEntry[] =>
            all
                .filter((row) => row.entry.kind === "Folder")
                .map((row) => ({ row, label: row.entry.path === "" ? "All folders" : row.label }))
                .map(({ row, label }) => ({
                    key: `folder:${row.entry.path}`,
                    label,
                    spoken: LibraryFolders.spoken(label, row.entry.path, row.count),
                    icon: "folder" as const,
                    depth: row.depth,
                    count: row.count,
                    on: row.entry.path === seen.folder,
                    pick: () => filter(() => shelf.showFolder(row.entry.path)),
                })),
        );
        services.overlays.contextMenu.follow(event, "Folder", lines, { below: true });
    }
</script>

{#snippet menuButton(
    label: string,
    onclick: (event: MouseEvent) => void,
    extra = "",
    spoken: string | undefined = undefined,
    narrow: string | undefined = undefined,
)}
    <button
        type="button"
        class={["pick", extra]}
        aria-haspopup="menu"
        aria-label={spoken}
        {onclick}
    >
        <span class="words">
            <bdi class={{ long: narrow }}>{label}</bdi>
            {#if narrow}<bdi class="last">{narrow}</bdi>{/if}
        </span>
        <Glyph name="down" color="var(--color-quiet)" />
    </button>
{/snippet}

<svelte:window onkeydown={keys} />

<div class={["library", { picking }]} bind:this={screen}>
    <div class="head">
        <div class="name">
            <h1>Artifacts</h1>
            {#if !$small && $repos.length > 1 && !allHidden}<p>{inViewWords}</p>{/if}
        </div>
        <div class="filter">
            <InputField
                placeholder="Filter by name or folder"
                value={$view.query}
                readonly={busy}
                oninput={(event) => filter(() => shelf.search(event.currentTarget.value))}
            />
        </div>
        {#if !$small}<RepoPicker api={services.api} {choice} counts={$counts} />{/if}
    </div>
    {#if picking}
        <SelectionBar
            shown={active}
            {count}
            {blocked}
            sets={chosenSets.length}
            files={chosenSets.reduce((sum, set) => sum + set.files.length, 0)}
            onall={() => filter(() => selection.all(keysShown()))}
            onmove={movePicked}
            ondelete={() => void deletePicked()}
            onclose={() => filter(endPicking)}
        />
    {/if}
    <div class="chips">
        <div class="line">
            {#each offered as kind (kind.id)}
                <Chip
                    label={kind.label}
                    selected={$view.kind === kind.id}
                    onclick={() => filter(() => shelf.showKind(kind.id))}
                />
            {/each}
        </div>
        <span class="space"></span>
        <div class="line">
            {#if $small}<RepoPicker api={services.api} {choice} counts={$counts} />{/if}
            {#if $small || services.platform.mobile}
                <button type="button" class="pick" onclick={() => filter(() => (selecting = true))}>
                    <Glyph name={MenuGlyph.of("select")} color="var(--color-quiet)" />
                    <span>Select</span>
                </button>
            {/if}
            {#if $inView.length === 1}
                {@render menuButton(folderLabel, folders, "place", fullPlace, lastFolder)}
            {/if}
            {@render menuButton(sortLabel, order)}
        </div>
    </div>
    {#if $failed.length > 0 && $listState !== "failed" && !allGone}
        <div class="trouble" role="status">
            <span>Could not read {$failed.map((entry) => entry.name).join(", ")}.</span>
            <button type="button" class="pick" onclick={() => shelf.retry()}>Try again</button>
        </div>
    {/if}
    {#if allHidden}
        <StateView title="All notebooks are hidden.">
            <PillButton label="Show all" onclick={() => void services.shown.showAll()} />
        </StateView>
    {:else if allGone}
        <StateView
            title={$inView.length === 1
                ? `The folder of ${$inView[0].name} is gone`
                : "The folders of these notebooks are gone"}
            message={$inView.map((entry) => entry.name).join(", ")}
        >
            <PillButton
                label={$inView.length === 1 ? "Notebook settings" : "Open settings"}
                onclick={() =>
                    $inView.length === 1
                        ? services.openSettings($inView[0].id)
                        : services.openSettings(null, "notebooks")}
            />
        </StateView>
    {:else if $listState === "failed"}
        <StateView title="The artifacts did not open">
            <PillButton label="Try again" kind="quiet" onclick={() => shelf.retry()} />
        </StateView>
    {:else if $listState === "ready" && $shown.length === 0}
        {#if $any}
            <StateView title="Nothing matches" />
        {:else}
            <StateView
                title="No artifacts yet"
                message="Pages, pictures and PDF files show here."
            />
        {/if}
    {:else}
        <div class="scroll" bind:this={scroller} {@attach watch}>
            <div style:height="{slice.before}px"></div>
            <div class={["grid", { top: slice.from === 0 }]}>
                {#each near as card (card.key)}
                    {#if ArtifactSets.isSet(card.entry)}
                        <SetCard
                            api={services.api}
                            repoId={card.repoId}
                            notebook={named.get(card.repoId)}
                            set={card.entry}
                            chosen={$looks[card.repoId]?.sets[card.entry.path]?.cover ?? null}
                            notesVersion={notes[card.repoId] ?? 0}
                            onwanted={(path) => shelf.wanted(card.repoId, path)}
                            onunwanted={(path) => shelf.unwanted(card.repoId, path)}
                            picked={$picked.has(card.key)}
                            {picking}
                            onopen={(set, event) =>
                                picks(card.key, event) || openSet(card.repoId, set)}
                            onmenu={(event, set) => setMenu(event, card, set)}
                        />
                    {:else}
                        <LibraryCard
                            api={services.api}
                            repoId={card.repoId}
                            notebook={named.get(card.repoId)}
                            item={card.entry}
                            notesVersion={notes[card.repoId] ?? 0}
                            onwanted={(path) => shelf.wanted(card.repoId, path)}
                            onunwanted={(path) => shelf.unwanted(card.repoId, path)}
                            picked={$picked.has(card.key)}
                            {picking}
                            onopen={(entry, event) =>
                                picks(card.key, event) ||
                                void open(card.repoId, entry.path, entry.kind)}
                            onmenu={(event, entry) => menu(event, card, entry)}
                        />
                    {/if}
                {/each}
            </div>
            <div style:height="{slice.after}px"></div>
        </div>
    {/if}
</div>

<style>
    .library {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: var(--size-22);
        height: 100%;
        padding: var(--size-46) var(--size-56) 0;
    }

    .head {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-18);
    }

    .name {
        flex: 1;
    }

    .name p {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-14);
        line-height: var(--leading-20);
    }

    h1 {
        margin: 0;
        font-size: var(--type-38);
        line-height: var(--leading-44);
        font-weight: 700;
        letter-spacing: var(--tracking-title);
    }

    .filter {
        width: var(--width-side);
    }

    .trouble {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-10);
        color: var(--color-clay);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .chips {
        display: flex;
        flex: none;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-6);
    }

    .space {
        flex: 1;
    }

    /* The check marks of the cards stay under the bar, which a phone has over the list. */
    .scroll {
        isolation: isolate;
    }

    /* The bar of the picked cards takes the place of this row. */
    .picking .chips {
        display: none;
    }

    .line {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-6);
    }

    .pick {
        --glyph-size: var(--size-14);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-6);
        height: var(--size-34);
        min-width: 0;
        max-width: 100%;
        padding: 0 var(--size-10);
        border-radius: var(--radius-round);
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .words {
        min-width: 0;
        max-width: var(--width-side);
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .last {
        display: none;
    }

    @media (hover: hover) {
        .pick:hover {
            background: var(--color-lift);
        }
    }

    @media (pointer: coarse) {
        .pick {
            min-height: var(--size-touch);
        }
    }

    /* The rows that are left out keep their height, so the browser must not move the place
       for them. */
    .scroll {
        /* One side of two is much narrower than the window. */
        container: library-cards / inline-size;
        flex: 1;
        min-height: 0;
        overflow: auto;
        overflow-anchor: none;
        padding: var(--focus-space) var(--focus-space) var(--size-24);
    }

    .grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        grid-auto-rows: max-content;
        align-content: start;
        gap: var(--size-22) var(--size-20);
    }

    /* The first card is the large one. */
    .grid.top > :global(:first-child) {
        grid-column: span 2;
    }

    /* The words of a card have their two lines also before the notes are read, so that every
       row has one height. */
    .grid :global(.words) {
        min-height: calc(var(--leading-20) + var(--size-1) + var(--size-19));
    }

    @container folium (max-width: 899.98px) {
        .grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
        }
    }

    @container library-cards (max-width: 499.98px) {
        .grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
        }
    }

    /* A phone keeps its two columns. */
    @container folium (min-width: 560px) {
        @container library-cards (max-width: 319.98px) {
            .grid {
                grid-template-columns: minmax(0, 1fr);
            }

            .grid.top > :global(:first-child) {
                grid-column: auto;
            }
        }
    }

    @container folium (max-width: 559.98px) {
        .library {
            gap: var(--size-14);
            padding: var(--size-16) var(--inset-phone) 0;
        }

        /* A phone has the title above the screen. */
        .name {
            display: none;
        }

        /* The least width of a field grows with its text, and would push it off the screen. */
        .filter {
            flex: 1;
            width: auto;
            min-width: 0;
        }

        /* The kinds are one line and the menus another; each scrolls sideways. */
        .chips {
            flex-direction: column;
            flex-wrap: nowrap;
            align-items: stretch;
        }

        .space {
            display: none;
        }

        /* A phone has the bar at the bottom, so the row stays, and the last cards can be
           scrolled out from under the bar. */
        .picking .chips {
            display: flex;
        }

        .picking .scroll {
            /* With large text the bar is higher. */
            padding-bottom: max(calc(2 * var(--size-52)), 6.5em);
        }

        /* The room around the buttons is for their focus ring, which the line would clip. It
           is taken back outside, so that nothing moves. */
        .line {
            margin: calc(-2 * var(--focus-space));
            padding: calc(2 * var(--focus-space));
            overflow-x: auto;
            scrollbar-width: none;
        }

        .line > :global(*) {
            flex: none;
        }

        /* A name that takes more than this part of the line is cut at its end. */
        .line > .pick.place {
            max-width: 60%;
        }

        .place .words {
            max-width: none;
        }

        .long {
            display: none;
        }

        .last {
            display: inline;
        }

        .grid {
            gap: var(--size-18) var(--size-14);
        }

        .grid.top > :global(:not(:first-child)),
        .grid:not(.top) > :global(*) {
            --height-card: var(--height-card-small);
        }
    }
</style>
