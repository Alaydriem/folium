<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import { get } from "svelte/store";
    import { FileActions } from "../../js/app/FileActions";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { SearchManager } from "../../js/app/SearchManager";
    import type { SearchHit as Hit } from "../../js/bindings";
    import { EntryLook } from "../look/parts/EntryLook";
    import { HitText } from "../search/HitText";
    import SearchResult from "../look/groups/SearchResult.svelte";
    import SearchSheet from "../look/panels/SearchSheet.svelte";
    import Chip from "../look/parts/Chip.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import type { GlyphName } from "../look/parts/GlyphName";
    import InputField from "../look/parts/InputField.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { HitEntry } from "../search/HitEntry";
    import { PlainHit } from "../search/PlainHit";
    import { SearchJumps } from "../search/SearchJumps";
    import type { SearchKind } from "../search/SearchKind";
    import { SearchSeeds } from "../search/SearchSeeds";
    import { ShellContext } from "../shell/ShellContext";
    import { TargetKinds } from "../shell/TargetKinds";

    interface Props {
        // The repo to search first.
        repoId: string;
        onclose: () => void;
    }
    let { repoId, onclose }: Props = $props();

    const services = ShellContext.use();
    const { repos } = services.repos;
    const seed = SearchSeeds.take();
    const manager = new SearchManager(
        services.api,
        () =>
            get(repos)
                .filter((repo) => !repo.missing)
                .map((repo) => repo.id),
        untrack(() => repoId),
        seed.folder,
    );
    const { state: search } = manager;
    void manager.search(seed.query);

    const kinds: { id: SearchKind; label: string }[] = [
        { id: "all", label: "Everything" },
        { id: "notes", label: "Notes" },
        { id: "artifacts", label: "Artifacts" },
    ];
    const names = $derived($search.hits.filter((hit) => hit.name_match));
    const texts = $derived($search.hits.filter((hit) => !hit.name_match));
    const repoName = $derived($repos.find((repo) => repo.id === repoId)?.name ?? "This repo");
    const { looks } = services.looks;
    const command = services.platform.mac ? "Cmd" : "Ctrl";
    const found = $derived(
        `${$search.matches} ${$search.matches === 1 ? "match" : "matches"} in ` +
            `${$search.notes} ${$search.notes === 1 ? "note" : "notes"}.`,
    );

    let root: HTMLDivElement;
    let gone = false;
    onDestroy(() => (gone = true));

    function where(hit: Hit): string {
        const folders = HitText.folders(hit.path);
        if ($search.scope === "all") {
            folders.unshift($repos.find((repo) => repo.id === hit.repo_id)?.name ?? "");
        }
        return folders.join(" / ");
    }

    // The line that holds the match, without the signs of Markdown.
    function parts(hit: Hit) {
        const plain = PlainHit.of(hit);
        return HitText.parts(plain.excerpt, plain.ranges);
    }

    function glyph(hit: Hit): GlyphName {
        if (hit.kind === "Note") return "note";
        return hit.kind === "Image" ? "image" : "artifact";
    }

    // The color of the folder of the file, else the color of its kind.
    function color(hit: Hit): string {
        const chosen = $looks[hit.repo_id]?.folderOf(hit.path).color;
        if (chosen) return `var(--color-${chosen.toLowerCase()})`;
        return hit.kind === "Note" ? "var(--color-soft)" : "var(--color-clay)";
    }

    async function open(hit: Hit, newTab: boolean): Promise<void> {
        const kind = TargetKinds.of(hit.kind);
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
        void services.tree.load(hit.repo_id);
        services.overlays.contextMenu.open(
            new MouseEvent("contextmenu", at),
            EntryLook.label(HitEntry.of(hit).name),
            new MenuBuilder(services).entry(hit.repo_id, HitEntry.of(hit)),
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
        parts={hit.name_match ? [] : parts(hit)}
        selected={index === $search.selected}
        count={hit.matches}
        onclick={(event) => open(hit, event.ctrlKey || event.metaKey)}
        oncontextmenu={(event) => menu(event, hit)}
    >
        {#snippet icon()}<Glyph name={glyph(hit)} color={color(hit)} />{/snippet}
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
            <Chip
                label={repoName}
                selected={$search.scope === "repo"}
                onclick={() => manager.scope("repo")}
            />
            <Chip
                label="All repos"
                selected={$search.scope === "all"}
                onclick={() => manager.scope("all")}
            />
            {#if seed.folder}<span class="folder">in {seed.folder}</span>{/if}
            <span class="space"></span>
            {#each kinds as kind (kind.id)}
                <Chip
                    label={kind.label}
                    selected={$search.kind === kind.id}
                    onclick={() => manager.show(kind.id)}
                />
            {/each}
        {/snippet}
        {#if names.length > 0}
            <p class="heading" role="presentation">Names</p>
            {#each names as hit, index (`${hit.repo_id}\n${hit.path}`)}
                {@render result(hit, index)}
            {/each}
        {/if}
        {#if texts.length > 0}
            <p class="heading" role="presentation">In text</p>
            {#each texts as hit, index (`${hit.repo_id}\n${hit.path}`)}
                {@render result(hit, names.length + index)}
            {/each}
        {/if}
        {#if $search.failed}
            <p class="heading" role="alert">The search did not work.</p>
        {:else if $search.answered && $search.hits.length === 0}
            <p class="heading" role="status">Nothing matches</p>
        {/if}
    </SearchSheet>
    {#if $search.answered && $search.hits.length > 0}
        <p class="foot">
            {#if $search.matches > 0}{found}{/if}
            <span class="keys">Enter opens, {command} Enter opens in a new tab.</span>
        </p>
    {/if}
</div>

<style>
    .search {
        display: flex;
        flex-direction: column;
        width: var(--width-search);
        max-width: 100%;
        max-height: 100%;
        min-height: 0;
        overflow: hidden;
        border-radius: var(--radius-search);
        background: var(--color-surface);
        box-shadow: var(--shadow-ask);
    }

    /* The sheet is the upper part of the panel, which has the ground and the shadow. */
    .search :global(.search-sheet) {
        flex: 0 1 auto;
        width: 100%;
        min-height: 0;
        border-radius: 0;
        box-shadow: none;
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
        }

        .done {
            display: flex;
        }

        .top > :global(.field) {
            flex: 1;
            min-width: 0;
        }

        .keys {
            display: none;
        }
    }
</style>
