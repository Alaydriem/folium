<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import { get, readable } from "svelte/store";
    import { AtlasKey } from "../../js/app/graph/AtlasKey";
    import { AtlasManager } from "../../js/app/graph/AtlasManager";
    import { AtlasView } from "../../js/app/graph/AtlasView";
    import { GraphAtlas } from "../../js/app/graph/GraphAtlas";
    import type { MapRequest } from "../../js/app/graph/MapRequest";
    import { MapRequests } from "../../js/app/graph/MapRequests";
    import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
    import GraphPane from "../graph/GraphPane.svelte";
    import NotebookHead from "../graph/NotebookHead.svelte";
    import NotebookIndex from "../graph/NotebookIndex.svelte";
    import NotebookIslands from "../graph/NotebookIslands.svelte";
    import RepoPicker from "../look/panels/RepoPicker.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { ShellContext } from "../shell/ShellContext";

    interface Props {
        repoId: string;
        // The note in the middle. Without it, the whole repo shows.
        path?: string;
        active: boolean;
        shown?: boolean;
    }
    let { repoId, path, active, shown: onScreen = active }: Props = $props();

    const shell = ShellContext.use();
    const own = untrack(() => repoId);
    const { repos } = shell.repos;
    const choice = shell.viewChoice();
    const { shown, chosen } = choice;
    const atlas = new GraphAtlas(shell.api, shell.events, shell.looks, shell.tree.trees, choice);
    onDestroy(() => atlas.destroy());
    const { focused, counts, broken } = atlas;
    const asked = MapRequests.shared.asked;

    // The graph of one note keeps to its notebook, as does a list not read yet.
    let alone = $derived(!!path || $repos.length === 0);
    // The notebook that shows by itself. Null for several, or none.
    let single = $derived.by(() => {
        if (alone) return own;
        if ($focused && $repos.some((one) => one.id === $focused)) return $focused;
        return $chosen.length === 1 ? $chosen[0].id : null;
    });
    // More than one is in the view, so the single one was opened from among them.
    let among = $derived(
        !alone &&
            single !== null &&
            ($chosen.length > 1 || !$chosen.some((repo) => repo.id === single)),
    );
    let closed = $derived(GraphAtlas.modeOf($chosen.length) === "closed");
    let reachable = $derived($chosen.filter((repo) => !repo.missing));
    let lost = $derived(
        $chosen
            .filter((repo) => repo.missing || $broken.includes(repo.id))
            .map((repo) => repo.name),
    );

    // The notebooks of the picture of several, and their graphs as one.
    let ids = $derived(
        single === null && !closed && reachable.length
            ? reachable.map((repo) => repo.id).join(" ")
            : null,
    );
    let source = $derived.by(() => {
        if (ids === null) return null;
        return untrack(
            () =>
                new AtlasManager(
                    reachable.map(({ id }) => ({
                        id,
                        manager: atlas.manager(id),
                        // A notebook can get another name while the picture shows.
                        get name() {
                            return nameOf(id);
                        },
                    })),
                ),
        );
    });
    let failing = $derived(source?.broken ?? readable<string[]>([]));
    let unread = $derived([...new Set([...lost, ...$failing])]);

    // Where the next notebook that is opened alone starts.
    let start = $state<string | null>(null);
    // Whether the note of the start is chosen there.
    let chooseStart = $state(true);
    let goto = $derived($asked?.repoId === single && !path ? $asked : null);
    // The failure of the graph that shows by itself.
    let failed = $derived(single === null ? readable(false) : atlas.manager(single).failed);
    // The request that this page was asked to show.
    let held: MapRequest | null = null;

    // On a phone the way back leads from a notebook that was opened among others to all of them.
    const phone = PhoneContext.find();
    const place = phone?.state;
    const small = phone?.small ?? readable(false);
    let inView = $derived(
        active && $place?.place.view === "screen" && $place.place.target.kind === "graph",
    );
    function drop(): void {
        if (held && get(asked) === held) MapRequests.shared.done();
        held = null;
    }

    $effect(() => atlas.showing(single));

    // A request for another notebook opens that one.
    $effect(() => {
        const wanted = $asked;
        if (!active || alone || !wanted || wanted.repoId === single) return;
        if ($repos.some((one) => one.id === wanted.repoId)) {
            start = null;
            atlas.enter(wanted.repoId);
        }
    });

    // A request that is not shown now must not move the map at a later time.
    $effect(() => {
        if (active && goto) held = goto;
        if (!active || $failed) drop();
    });
    onDestroy(drop);

    function nameOf(id: string): string {
        return $repos.find((one) => one.id === id)?.name ?? "All folders";
    }

    function open(id: string, of: string): void {
        void shell.tabs.open({ kind: "note", repoId: id, path: of }, { newTab: true });
    }

    function focus(id: string, of: string): void {
        NoteGraphRequests.shared.show(id, of);
        open(id, of);
    }

    function alongside(key: string, choose = true): void {
        const { id, path: at } = AtlasKey.split(key);
        start = at;
        chooseStart = choose;
        atlas.enter(id);
    }

    let leaves = $derived(among && inView && $small);

    function back(): void {
        // A request that still waits must not open that notebook again.
        MapRequests.shared.done();
        start = null;
        atlas.leave();
    }
</script>

{#snippet picker()}
    {#if unread.length}
        <span class="lost" role="status">Could not read {unread.join(", ")}.</span>
    {/if}
    {#if $failing.length}
        <PillButton label="Try again" kind="quiet" onclick={() => void source?.load()} />
    {/if}
    <RepoPicker api={shell.api} {choice} counts={$counts} />
{/snippet}

{#snippet allNotebooks()}
    <PillButton label="All notebooks" kind="quiet" onclick={back}>
        {#snippet icon()}<Glyph name="back" />{/snippet}
    </PillButton>
{/snippet}

{#snippet head(id: string, width: number)}
    {const repo = $derived($repos.find((one) => one.id === id))}
    {#if repo}
        <NotebookHead
            {repo}
            manager={atlas.manager(id)}
            count={$counts[id]}
            room={width}
            contextMenu={shell.overlays.contextMenu}
        />
    {/if}
{/snippet}

{#snippet others()}
    <NotebookIndex
        repos={$chosen.filter((repo) => repo.id !== single)}
        counts={$counts}
        onpick={(id) => {
            MapRequests.shared.done();
            start = null;
            atlas.enter(id);
        }}
    />
{/snippet}

{#if single !== null}
    {#key single}
        {const id = untrack(() => single as string)}
        <GraphPane
            manager={atlas.manager(id)}
            overlays={shell.overlays}
            {path}
            name={nameOf(id)}
            {active}
            shown={onScreen}
            legend
            onopen={(of) => open(id, of)}
            onfocus={(of) => focus(id, of)}
            {goto}
            onshown={() => MapRequests.shared.done()}
            {start}
            {chooseStart}
            onstarted={() => (start = null)}
            onleave={leaves ? back : undefined}
            framed={among ? id : undefined}
            head={among ? head : undefined}
            lead={among ? allNotebooks : undefined}
            trail={!alone && $shown.length > 1 ? picker : undefined}
            aside={among && closed ? others : undefined}
        />
    {/key}
{:else if $chosen.length === 0}
    <div class="none">
        <span>All notebooks are hidden.</span>
        <PillButton label="Show all" kind="quiet" onclick={() => void shell.shown.showAll()} />
    </div>
{:else if closed}
    <NotebookIslands {atlas} repos={$chosen} trail={picker} />
{:else if ids === null}
    <div class="none">
        {@render picker()}
    </div>
{:else}
    {#key ids}
        {const picture = untrack(() => source!)}
        <GraphPane
            manager={picture}
            makeView={() => new AtlasView(picture)}
            overlays={shell.overlays}
            {active}
            shown={onScreen}
            legend
            onopen={(key) => open(AtlasKey.split(key).id, AtlasKey.split(key).path)}
            onfocus={(key) => focus(AtlasKey.split(key).id, AtlasKey.split(key).path)}
            onnotebook={alongside}
            {head}
            trail={picker}
        />
    {/key}
{/if}

<style>
    .none {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--size-12);
        width: 100%;
        height: 100%;
        color: var(--color-soft);
        font-size: var(--type-13);
        background: var(--color-surface);
    }

    .lost {
        color: var(--color-sun);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }
</style>
