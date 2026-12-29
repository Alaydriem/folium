<script lang="ts">
    import { untrack } from "svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import FileTree from "./FileTree.svelte";
    import InboxList from "./InboxList.svelte";
    import { NotebookMenu } from "./NotebookMenu";
    import NotebookRow from "./NotebookRow.svelte";
    import PinnedList from "./PinnedList.svelte";
    import type { ShellServices } from "./ShellServices";
    import { SyncReason } from "./SyncReason";

    interface Props {
        services: ShellServices;
        // The ideas of all shown notebooks take the place of the list.
        inbox?: boolean;
        // A row to bring into view. A new object asks again.
        bring?: { repoId: string; path: string };
        onopened?: () => void;
    }
    let { services, inbox = false, bring, onopened }: Props = $props();

    const { repos, sync, troubles, paused } = untrack(() => services.repos);
    const shown = untrack(() => services.shown.shown);
    const opened = untrack(() => services.opened.open);
    const trees = untrack(() => services.tree.trees);
    const menu = untrack(() => new NotebookMenu(services));

    const shownIds = $derived(new Set($shown.map((repo) => repo.id)));

    let scroller = $state<HTMLDivElement>();
    let content = $state<HTMLDivElement>();
    let moved = $state(0);
    const fileTrees: Record<string, ReturnType<typeof FileTree> | undefined> = $state({});

    // The trees draw only the rows in view, so they follow each change of the height.
    $effect(() => {
        if (!content || !scroller || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() => untrack(() => moved++));
        observer.observe(content);
        observer.observe(scroller);
        return () => observer.disconnect();
    });

    function isOpen(repoId: string): boolean {
        return shownIds.has(repoId) && $opened.includes(repoId);
    }

    // A hidden notebook stays closed.
    function press(repoId: string): void {
        if (!shownIds.has(repoId)) return;
        void services.opened.toggle(repoId);
        void services.repos.select(repoId);
    }

    function focusRow(at: number): void {
        const repo = $repos[at];
        if (!repo) return;
        scroller?.querySelector<HTMLElement>(`[data-notebook="${CSS.escape(repo.id)}"]`)?.focus();
    }

    // The last row of a notebook, which is its own row while it is closed.
    function focusLast(at: number): void {
        const repo = $repos[at];
        if (repo && !(isOpen(repo.id) && fileTrees[repo.id]?.focusEnd(true))) focusRow(at);
    }

    function focusInto(at: number): boolean {
        const repo = $repos[at];
        return !!repo && isOpen(repo.id) && !!fileTrees[repo.id]?.focusEnd(false);
    }

    function keys(event: KeyboardEvent, at: number): void {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const repo = $repos[at];
        if (event.key === "ArrowDown") {
            if (!focusInto(at)) focusRow(at + 1);
        } else if (event.key === "ArrowUp") focusLast(at - 1);
        else if (event.key === "Home") focusRow(0);
        else if (event.key === "End") focusLast($repos.length - 1);
        else if (event.key === "ArrowRight") {
            if (!isOpen(repo.id)) press(repo.id);
            else focusInto(at);
        } else if (event.key === "ArrowLeft") {
            if (isOpen(repo.id)) press(repo.id);
        } else return;
        event.preventDefault();
    }

    function edge(at: number, to: "row" | "next" | "first" | "last"): void {
        if (to === "row") focusRow(at);
        else if (to === "next") focusRow(at + 1);
        else if (to === "first") focusRow(0);
        else focusLast($repos.length - 1);
    }

    function add(event: MouseEvent): void {
        services.overlays.contextMenu.open(event, "Add", menu.add());
    }
</script>

<div class="scroller" bind:this={scroller} onscroll={() => moved++}>
    <div class="content" bind:this={content}>
        {#if inbox}
            <InboxList {services} repos={$shown} {onopened} />
        {:else}
            <PinnedList {services} repos={$shown} {onopened} />
            <div class="label">
                <SectionLabel text="Notebooks" inset />
                <button
                    type="button"
                    class="add"
                    aria-label="Add"
                    aria-haspopup="menu"
                    onclick={add}
                >
                    <Glyph name="plus" color="var(--color-quiet)" />
                </button>
            </div>
            {#if $shown.length === 0}
                <div class="all-hidden">
                    <p class="note">All notebooks are hidden.</p>
                    <PillButton
                        kind="quiet"
                        label="Show all"
                        onclick={() => void services.shown.showAll()}
                    />
                </div>
            {/if}
            <div class="notebooks">
                {#each $repos as repo, at (repo.id)}
                    {const open = $derived(isOpen(repo.id))}
                    {const tree = $derived($trees[repo.id])}
                    {const reason = $derived(
                        SyncReason.of([repo], $sync, $troubles, Date.now(), $paused),
                    )}
                    <div class="block" role="group" aria-label={repo.name}>
                        <NotebookRow
                            {services}
                            {repo}
                            {open}
                            hidden={!shownIds.has(repo.id)}
                            waits={reason.line === "question" ? reason.text : ""}
                            onpress={() => press(repo.id)}
                            onkeys={(event) => keys(event, at)}
                        />
                        {#if open}
                            {#if repo.missing}
                                <p class="note">The folder of this notebook is gone.</p>
                            {:else if tree?.failed}
                                <p class="note">Folium cannot read this folder.</p>
                                <PillButton
                                    kind="quiet"
                                    label="Try again"
                                    onclick={() => services.tree.load(repo.id)}
                                />
                            {:else if tree}
                                {#if tree.entries.length === 0}
                                    <p class="note">This notebook has no files yet.</p>
                                {/if}
                                <FileTree
                                    bind:this={fileTrees[repo.id]}
                                    {services}
                                    repoId={repo.id}
                                    label="Files of {repo.name}"
                                    {onopened}
                                    bring={bring?.repoId === repo.id ? bring : undefined}
                                    outer={scroller ?? null}
                                    {moved}
                                    onedge={(to) => edge(at, to)}
                                />
                            {/if}
                        {/if}
                    </div>
                {/each}
            </div>
        {/if}
    </div>
</div>

<style>
    .scroller {
        flex: 1;
        min-height: 0;
        overflow-x: hidden;
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-color: var(--color-hair) transparent;
    }

    .content,
    .notebooks,
    .block {
        display: flex;
        flex-direction: column;
    }

    .content {
        gap: var(--size-8);
    }

    .notebooks {
        gap: var(--size-4);
    }

    .label {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--size-4) var(--size-4) 0 0;
    }

    .add {
        --glyph-size: var(--size-16);
        display: flex;
        align-items: center;
        justify-content: center;
        width: var(--size-25);
        height: var(--size-24);
        border-radius: var(--radius-control);
    }

    @media (hover: hover) {
        .add:hover {
            background: var(--color-lift);
        }
    }

    .all-hidden {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--size-8);
    }

    .note {
        margin: 0;
        padding: 0 var(--size-9);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }
</style>
