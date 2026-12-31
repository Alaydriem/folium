<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import { derived, get, readable, writable } from "svelte/store";
    import { FileActions } from "../../js/app/FileActions";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { SearchManager } from "../../js/app/SearchManager";
    import { ViewChoice } from "../../js/app/ViewChoice";
    import type { SearchHit as Hit, TreeEntry } from "../../js/bindings";
    import { EntryLook } from "../look/parts/EntryLook";
    import { HitText } from "../search/HitText";
    import SearchResult from "../look/groups/SearchResult.svelte";
    import RepoPicker from "../look/panels/RepoPicker.svelte";
    import SearchSheet from "../look/panels/SearchSheet.svelte";
    import Chip from "../look/parts/Chip.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import type { GlyphName } from "../look/parts/GlyphName";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RepoTile from "../look/parts/RepoTile.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { RepoDye } from "../repos/RepoDye";
    import { PhoneContext } from "../phone/PhoneContext";
    import { PhoneMenus } from "../phone/PhoneMenus";
    import { HitEntry } from "../search/HitEntry";
    import { PlainHit } from "../search/PlainHit";
    import { SearchJumps } from "../search/SearchJumps";
    import type { SearchKind } from "../search/SearchKind";
    import type { RepoTree } from "../shell/RepoTree";
    import { SearchSeeds } from "../search/SearchSeeds";
    import { ShellContext } from "../shell/ShellContext";
    import { TargetKinds } from "../shell/TargetKinds";

    interface Props {
        // The notebook of a folder that no notebook was named for.
        repoId: string;
        onclose: () => void;
    }
    let { repoId, onclose }: Props = $props();

    const services = ShellContext.use();
    const small = PhoneContext.find()?.small ?? readable(false);
    const { repos } = services.repos;
    const { shown: visible } = services.shown;
    const seed = SearchSeeds.take();

    // A folder of a hidden notebook is searched too, for as long as it alone is chosen.
    const extra = writable(seed.repoId);
    // By id: for a moment the shown ones can still be those of the list before.
    const pool = derived([repos, visible, extra], ([$repos, $visible, $extra]) => {
        const ids = new Set([$extra, ...$visible.map((repo) => repo.id)]);
        return $repos.filter((repo) => ids.has(repo.id));
    });
    const choice = new ViewChoice(pool);
    if (seed.repoId) choice.only(seed.repoId);

    const home = seed.repoId || untrack(() => repoId);
    const manager = new SearchManager(
        services.api,
        repos,
        pool,
        choice.chosen,
        seed.folder ? { repoId: home, path: seed.folder } : null,
    );
    const { state: search, notSearched } = manager;
    void manager.search(seed.query);
    onDestroy(() => manager.cleanup());
    onDestroy(
        choice.chosen.subscribe((list) => {
            if (seed.repoId && !(list.length === 1 && list[0].id === seed.repoId)) extra.set("");
        }),
    );

    const kinds: { id: SearchKind; label: string }[] = [
        { id: "all", label: "Everything" },
        { id: "notes", label: "Notes" },
        { id: "artifacts", label: "Artifacts" },
    ];
    const headings: Record<Hit["group"], string> = {
        Name: "Names",
        Text: "In text",
        Folder: "By folder",
    };
    // Each group with the place of its first hit in the whole list.
    const groups = $derived.by(() => {
        let start = 0;
        return SearchManager.GROUPS.map((group) => {
            const hits = $search.hits.filter((hit) => hit.group === group);
            const found = { group, hits, start };
            start += hits.length;
            return found;
        }).filter((found) => found.hits.length > 0);
    });
    const allHidden = $derived($repos.length > 0 && $pool.length === 0);
    // With one notebook alone, its name says nothing.
    const several = $derived($repos.length > 1);
    const broken = $derived(
        $repos.filter((repo) => $search.failed.includes(repo.id)).map((repo) => repo.name),
    );
    const hiddenLine = $derived.by(() => {
        const names = $notSearched.map((repo) => repo.name);
        if (names.length === 0) return "";
        if (names.length === 1) return `${names[0]} is hidden and was not searched.`;
        if (names.length === 2) {
            return `${names[0]} and ${names[1]} are hidden and were not searched.`;
        }
        return `${names.length} hidden notebooks were not searched.`;
    });
    const { looks } = services.looks;
    const { trees } = services.tree;
    const command = services.platform.mac ? "Cmd" : "Ctrl";
    const found = $derived(
        `${$search.matches} ${$search.matches === 1 ? "match" : "matches"} in ` +
            `${$search.notes} ${$search.notes === 1 ? "note" : "notes"}.`,
    );

    let root: HTMLDivElement;
    let gone = false;
    onDestroy(() => (gone = true));

    function repoOf(hit: Hit) {
        return $repos.find((repo) => repo.id === hit.repo_id);
    }

    function where(hit: Hit): string {
        const folders = HitText.folders(hit.path);
        if (several) {
            folders.unshift(repoOf(hit)?.name ?? "");
        }
        return folders.join(" / ");
    }

    // The line that holds the match, without the signs of Markdown.
    function parts(hit: Hit) {
        const plain = PlainHit.of(hit);
        return HitText.parts(plain.excerpt, plain.ranges);
    }

    // The search tells a kind by the name. The file list, once read, knows what the file holds.
    function entryOf(hit: Hit, read: Record<string, RepoTree>): TreeEntry {
        const listed = read[hit.repo_id]?.entries.find((one) => one.path === hit.path);
        return listed ?? HitEntry.of(hit);
    }

    function glyph(hit: Hit): GlyphName {
        const { kind, name } = entryOf(hit, $trees);
        if (kind === "Note") return "note";
        if (kind === "Text") return EntryLook.sign(name);
        return kind === "Image" ? "image" : "artifact";
    }

    const kindNames: Partial<Record<TreeEntry["kind"], string>> = {
        Artifact: "Page",
        Image: "Picture",
        Pdf: "PDF",
    };

    // With the sign of the notebook as the icon, the kind of a file stands beside its name.
    function kindMark(hit: Hit) {
        if (hit.kind === "Note" || !several) return undefined;
        return { glyph: glyph(hit), label: kindName(hit), color: color(hit) };
    }

    function kindName(hit: Hit): string {
        const { kind, name } = entryOf(hit, $trees);
        if (kind === "Text") return EntryLook.sign(name) === "list" ? "Text" : "Code";
        return kindNames[kind] ?? "File";
    }

    // The color of the folder of the file, else the color of its kind.
    function color(hit: Hit): string {
        const chosen = $looks[hit.repo_id]?.folderOf(hit.path).color;
        if (chosen) return `var(--color-${chosen.toLowerCase()})`;
        return hit.kind === "Note" ? "var(--color-soft)" : "var(--color-clay)";
    }

    async function open(hit: Hit, newTab: boolean): Promise<void> {
        const kind = TargetKinds.of(entryOf(hit, get(trees)).kind);
        onclose();
        if (!kind) {
            try {
                await services.api.openExternal(hit.repo_id, hit.path);
            } catch {
                services.overlays.toast.show(`Could not open ${hit.title}.`);
            }
            return;
        }
        await services.tabs.open({ kind, repoId: hit.repo_id, path: hit.path }, { newTab });
        await tick();
        if (kind === "note" && hit.at !== null) SearchJumps.ask(hit);
    }

    // No menu and no question shows over the search panel, so it closes first.
    function menu(event: MouseEvent, hit: Hit): void {
        event.preventDefault();
        const at = { clientX: event.clientX, clientY: event.clientY };
        onclose();
        const entry = entryOf(hit, get(trees));
        void services.tree.load(hit.repo_id);
        const lines = new MenuBuilder(services).entry(hit.repo_id, entry);
        services.overlays.contextMenu.open(
            new MouseEvent("contextmenu", at),
            EntryLook.label(entry.name),
            $small ? PhoneMenus.trim(lines) : lines,
        );
    }

    async function keys(event: KeyboardEvent): Promise<void> {
        const hit = manager.chosen();
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            manager.step(event.key === "ArrowDown" ? 1 : -1);
            await tick();
            if (!gone) {
                root.querySelector('[aria-selected="true"]')?.scrollIntoView?.({
                    block: "nearest",
                });
            }
        } else if (event.key === "Enter" && hit) {
            event.preventDefault();
            await open(hit, event.ctrlKey || event.metaKey);
        } else if (event.key === "F2" && hit) {
            event.preventDefault();
            onclose();
            await new FileActions(services).rename(hit.repo_id, HitEntry.of(hit));
        }
    }

    $effect(() => root.querySelector("input")?.focus());
</script>

{#snippet result(hit: Hit, index: number)}
    <SearchResult
        title={EntryLook.label(hit.title)}
        place={where(hit)}
        parts={hit.group === "Name" ? [] : parts(hit)}
        selected={index === $search.selected}
        count={hit.matches}
        kind={kindMark(hit)}
        onclick={(event) => open(hit, event.ctrlKey || event.metaKey)}
        oncontextmenu={(event) => menu(event, hit)}
    >
        {#snippet icon()}
            {#if several}
                <RepoTile
                    color={RepoDye.of(repoOf(hit)?.settings)}
                    icon={RepoDye.icon(repoOf(hit)?.settings ?? {})}
                />
            {:else}
                <Glyph name={glyph(hit)} color={color(hit)} />
            {/if}
        {/snippet}
    </SearchResult>
{/snippet}

<div class="search" bind:this={root}>
    <SearchSheet>
        {#snippet field()}
            <div class="top">
                <span class="done">
                    <RoundButton aria-label="Back" onclick={onclose}>
                        {#snippet icon()}<Glyph name="back" />{/snippet}
                    </RoundButton>
                </span>
                <InputField
                    autofocus
                    placeholder="Search notes and artifacts"
                    value={$search.query}
                    oninput={(event) => manager.search(event.currentTarget.value)}
                    onkeydown={keys}
                />
            </div>
        {/snippet}
        {#snippet scope()}
            <RepoPicker api={services.api} {choice} counts={$search.counts} />
            {#if $search.folder}<span class="folder">in {$search.folder}</span>{/if}
            <span class="space"></span>
            {#each kinds as kind (kind.id)}
                <Chip
                    label={kind.label}
                    selected={$search.kind === kind.id}
                    onclick={() => manager.show(kind.id)}
                />
            {/each}
            <Chip
                label="Titles only"
                selected={$search.titlesOnly}
                onclick={() => manager.titlesOnly(!$search.titlesOnly)}
            />
        {/snippet}
        {#each groups as { group, hits, start } (group)}
            <p class="heading" role="presentation">{headings[group]}</p>
            {#each hits as hit, index (`${hit.repo_id}\n${hit.path}`)}
                {@render result(hit, start + index)}
            {/each}
        {/each}
        {#if allHidden}
            <p class="heading" role="status">All notebooks are hidden.</p>
            <span class="again">
                <PillButton label="Show all" onclick={() => void services.shown.showAll()} />
            </span>
        {:else if $search.broken}
            <p class="heading" role="alert">The search did not work.</p>
        {:else if $search.answered && $search.hits.length === 0}
            <p class="heading" role="status">Nothing matches</p>
        {/if}
    </SearchSheet>
    {#if broken.length > 0 && !$search.broken}
        <p class="foot" role="status">Could not search {broken.join(", ")}.</p>
    {/if}
    {#if !allHidden && hiddenLine && $search.answered}
        <p class="foot hidden">
            <Glyph name="hidden" color="var(--color-quiet)" />
            <span>{hiddenLine}</span>
        </p>
    {/if}
    {#if $search.answered && $search.hits.length > 0}
        <p class="foot">
            {#if $search.matches > 0}{found}{/if}
            <span class="keys">Enter opens, {command} Enter opens in a new tab.</span>
        </p>
    {/if}
</div>

<style>
    .search {
        position: relative;
        display: flex;
        flex-direction: column;
        width: var(--width-search);
        max-width: 100%;
        max-height: 100%;
        min-height: 0;
        border-radius: var(--radius-search);
        background: var(--color-surface);
        box-shadow: var(--shadow-ask);
    }

    /* The sheet is the upper part of the panel, which has the ground and the shadow. */
    .search :global(.search-sheet) {
        flex: 0 1 auto;
        width: 100%;
        min-height: 0;
        border-radius: var(--radius-search) var(--radius-search) 0 0;
        box-shadow: none;
    }

    /* The list of notebooks opens from the left edge, over the results. */
    .search :global(.picker .list) {
        right: auto;
        left: 0;
    }

    .hidden {
        --glyph-size: var(--size-14);
        display: flex;
        align-items: center;
        gap: var(--size-10);
    }

    .top {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-8);
    }

    .done {
        display: none;
        flex: none;
    }

    .folder {
        align-self: center;
        padding-left: var(--size-8);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .space {
        flex: 1;
    }

    .heading {
        flex: none;
        margin: 0;
        padding: var(--size-8) var(--size-13) var(--size-2);
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .again {
        display: flex;
        padding: var(--size-8) var(--size-13);
    }

    .foot {
        flex: none;
        margin: 0;
        padding: var(--size-10) var(--size-24) var(--size-14);
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
        font-variant-numeric: lining-nums;
    }

    @container folium (max-width: 559.98px) {
        .search {
            width: 100%;
            height: 100%;
            border-radius: 0;
            box-shadow: none;
        }

        .search :global(.search-sheet) {
            flex: 1;
            height: auto;
            border-radius: 0;
        }

        .done {
            display: flex;
        }

        .top > :global(.field) {
            flex: 1;
            min-width: 0;
        }

        /* The panel keeps the inset of the device; the words keep 24 px from the edge. */
        .foot {
            padding-bottom: max(var(--size-14), calc(var(--size-24) - var(--inset-bottom)));
            padding-inline: var(--inset-phone);
        }

        .keys {
            display: none;
        }
    }
</style>
