<script lang="ts">
    import { onDestroy } from "svelte";
    import type { Attachment } from "svelte/attachments";
    import { DropGuard } from "../../js/app/files/DropGuard";
    import type { FolderInView } from "../../js/app/files/FolderInView";
    import { TreeDrag } from "../../js/app/files/TreeDrag";
    import { MenuTarget } from "../../js/app/overlay/MenuTarget";
    import { MenuGlyph } from "../overlay/MenuGlyph";
    import type { Repo } from "../../js/bindings";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RepoTile from "../look/parts/RepoTile.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import { RepoDye } from "../repos/RepoDye";
    import FileTree from "../shell/FileTree.svelte";
    import { NotebookDrop } from "../shell/NotebookDrop";
    import { NotebookMenu } from "../shell/NotebookMenu";
    import { ShellContext } from "../shell/ShellContext";
    import { SyncReason } from "../shell/SyncReason";
    import { SetupText } from "../sync/SetupText";
    import { PhoneMenus } from "./PhoneMenus";

    // The notebooks, each with its files below it while it is open.
    interface Props {
        // The scroller of the page, and a number that changes when it scrolls or grows.
        outer: HTMLElement | null;
        moved: number;
        // The height in px of the lines that lie over the top of the list.
        inset: number;
        onview: (repoId: string, view: FolderInView | null) => void;
    }
    let { outer, moved, inset, onview }: Props = $props();

    const services = ShellContext.use();
    const { repos, sync, troubles, paused } = services.repos;
    const { jobs } = services.repos.setups;
    const { shown } = services.shown;
    const { open: opened } = services.opened;
    const { trees } = services.tree;
    const menu = new NotebookMenu(services);
    const dragView = TreeDrag.shared.view;
    // The notebook whose row would take a dragged row to the top.
    const taking = $derived(
        $dragView?.over === "notebook" && $dragView.to === null ? $dragView.repoId : null,
    );

    const shownIds = $derived(new Set($shown.map((repo) => repo.id)));
    const label = $derived(
        $shown.length === $repos.length
            ? `All ${$repos.length} shown`
            : `${$shown.length} of ${$repos.length} shown`,
    );

    const fileTrees: Record<string, ReturnType<typeof FileTree> | undefined> = $state({});

    export function treeOf(repoId: string): ReturnType<typeof FileTree> | undefined {
        return fileTrees[repoId];
    }

    function isOpen(repoId: string): boolean {
        return shownIds.has(repoId) && $opened.includes(repoId);
    }

    interface Said {
        text: string;
        waits: boolean;
        open?: () => void;
        // Shows the icon of the line, and with `setup` the way to the setup.
        glyph?: "sync" | "synced";
        setup?: () => void;
    }

    // What needs the person, what a setup does, or nothing.
    function line(repo: Repo): Said | null {
        if (repo.missing) return { text: "Folder not found", waits: true };
        const setup = () => void services.setUpSync(repo.id);
        const told = SetupText.said($jobs[repo.id], $sync[repo.id]);
        if (told === SetupText.CONNECTING) return { text: told, waits: false, open: setup };
        const reason = SyncReason.of([repo], $sync, $troubles, Date.now(), $paused);
        const open = () =>
            void (reason.toSwitch
                ? services.openSettings(null, "sync")
                : services.tabs.reveal({ kind: "sync", repoId: repo.id }));
        // A hidden notebook still says what it waits for.
        if (reason.sign) {
            const own = `${repo.name}: `;
            const text = reason.text.startsWith(own) ? reason.text.slice(own.length) : reason.text;
            return { text, waits: true, open };
        }
        if (!shownIds.has(repo.id)) return { text: "Hidden", waits: false };
        if (told && !reason.toSwitch) return { text: told, waits: false, glyph: "synced" };
        if (reason.toSwitch && repo.settings.sync_on) {
            return { text: reason.text, waits: false, open };
        }
        if (reason.local) return { text: reason.text, waits: false, glyph: "sync", setup };
        return null;
    }

    // One attachment for each notebook: a new one would close the open menu.
    const targets = new Map<string, Attachment<HTMLElement>>();

    function target(repo: Repo): Attachment<HTMLElement> {
        const { id } = repo;
        const kept = targets.get(id);
        if (kept) return kept;
        const attach = MenuTarget.attach({
            get title() {
                return $repos.find((one) => one.id === id)?.name ?? "";
            },
            entries: () => menu.entries(id),
            overlays: services.overlays,
        });
        targets.set(id, attach);
        return attach;
    }

    // The notebook whose row a drag of the mouse is on.
    let dropOn = $state<string | null>(null);
    onDestroy(DropGuard.onEnd(() => (dropOn = null)));

    // In a narrow window of a PC the mouse drags here too.
    function dropsOf(repo: Repo): NotebookDrop {
        return new NotebookDrop(services, repo.id, () => shownIds.has(repo.id) && !repo.missing);
    }

    function leave(event: DragEvent & { currentTarget: HTMLElement }): void {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dropOn = null;
    }

    // A hidden notebook stays closed.
    function press(repoId: string): void {
        if (!shownIds.has(repoId)) return;
        void services.opened.toggle(repoId);
        void services.repos.select(repoId);
    }
</script>

<div class="label"><SectionLabel text={label} /></div>
{#each $repos as repo (repo.id)}
    {const open = $derived(isOpen(repo.id))}
    {const tree = $derived($trees[repo.id])}
    {const said = $derived(line(repo))}
    <div class={["block", { hidden: !shownIds.has(repo.id) }]} data-block={repo.id}>
        <div
            class={["notebook", { takes: taking === repo.id }]}
            data-notebook-row={repo.id}
            data-drop-target={dropOn === repo.id || taking === repo.id || undefined}
            role="presentation"
            ondragover={(event) => dropsOf(repo).over(event) && (dropOn = repo.id)}
            ondragleave={leave}
            ondrop={(event) => {
                dropOn = null;
                dropsOf(repo).drop(event);
            }}
            {@attach target(repo)}
        >
            <button
                type="button"
                class="open"
                data-notebook={repo.id}
                aria-expanded={open}
                aria-disabled={!shownIds.has(repo.id) || undefined}
                onclick={() => press(repo.id)}
            >
                <span class="arrow">
                    {#if shownIds.has(repo.id)}
                        <Glyph name={open ? "down" : "right"} color="var(--color-quiet)" />
                    {/if}
                </span>
                <RepoTile color={RepoDye.of(repo.settings)} icon={RepoDye.icon(repo.settings)} />
                <bdi class="name">{repo.name}</bdi>
            </button>
            <RoundButton
                aria-label="{shownIds.has(repo.id) ? 'Hide' : 'Show'} {repo.name}"
                onclick={() => void services.shown.toggle(repo.id)}
            >
                {#snippet icon()}
                    <Glyph
                        name={shownIds.has(repo.id) ? "eye" : "hidden"}
                        color="var(--color-quiet)"
                    />
                {/snippet}
            </RoundButton>
        </div>
        {#if said}
            {#if said.glyph}
                <div class="said state">
                    <Glyph name={said.glyph} color="var(--color-quiet)" />
                    <span>{said.text}</span>
                    {#if said.setup}
                        <button type="button" class="setup" onclick={said.setup}>
                            Set up sync
                        </button>
                    {/if}
                </div>
            {:else if said.open}
                <button type="button" class={["said", { waits: said.waits }]} onclick={said.open}>
                    {said.text}
                </button>
            {:else}
                <p class={["said", { waits: said.waits }]}>{said.text}</p>
            {/if}
        {/if}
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
                    <div class="ready">
                        <Glyph
                            name={MenuGlyph.of(RepoDye.icon(repo.settings))}
                            color={RepoDye.of(repo.settings)}
                        />
                        <h2>Your notebook is ready</h2>
                        <p>Tap the plus and write your first note.</p>
                    </div>
                {/if}
                <FileTree
                    bind:this={fileTrees[repo.id]}
                    {services}
                    repoId={repo.id}
                    label="Files of {repo.name}"
                    arrange={PhoneMenus.trim}
                    {outer}
                    {moved}
                    {inset}
                    onview={(view) => onview(repo.id, view)}
                    short
                    arrows
                    follow={false}
                />
            {/if}
        {/if}
    </div>
{/each}
{#if $repos.length > 0 && $shown.length === 0}
    <div class="add">
        <PillButton kind="quiet" label="Show all" onclick={() => void services.shown.showAll()} />
    </div>
{/if}
<div class="add">
    <PillButton kind="quiet" onclick={() => void services.openSettings(null, "notebooks")}>
        {#snippet children()}<Glyph name="plus" />Add a notebook{/snippet}
    </PillButton>
</div>

<style>
    .label {
        flex: none;
        padding: var(--size-8) var(--size-8) var(--size-4);
    }

    .block {
        display: flex;
        flex: none;
        flex-direction: column;
    }

    .notebook {
        --round-size: var(--size-48);
        --glyph-size: var(--size-20);
        display: flex;
        align-items: center;
        min-height: var(--size-56);
        border-radius: var(--radius-row-large);
    }

    .open {
        --tile-size: var(--size-34);
        --tile-mark: var(--size-18);
        display: flex;
        flex: 1;
        align-items: center;
        gap: var(--size-14);
        min-width: 0;
        min-height: var(--size-56);
        padding: 0 var(--size-4);
        border-radius: var(--radius-row-large);
    }

    .open:active,
    .notebook:global([data-menu-open]) {
        background: var(--color-hair);
    }

    /* For files from outside. A dragged row fills the row in its place. */
    .notebook[data-drop-target]:not(.takes) {
        box-shadow: inset 0 0 0 var(--size-2) var(--color-accent);
    }

    .notebook.takes {
        background: var(--color-accent-wash);
    }

    .arrow {
        --glyph-size: var(--size-12);
        display: flex;
        flex: none;
        width: var(--size-12);
    }

    .name {
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-16);
        font-weight: 700;
        line-height: var(--leading-24);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .takes .name {
        color: var(--color-accent);
    }

    /* Stands below the name, past the arrow and the tile. */
    .said {
        align-self: flex-start;
        min-height: var(--size-touch);
        margin: calc(-1 * var(--size-10)) 0 0;
        padding: 0 var(--size-8) 0
            calc(var(--size-4) + var(--size-12) + var(--size-34) + 2 * var(--size-14));
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        text-align: left;
    }

    .state {
        --glyph-size: var(--size-16);
        display: flex;
        align-items: center;
        align-self: stretch;
        gap: var(--size-8);
        /* Starts at the tile, so that the words and the button each have room for one line. */
        padding-left: calc(var(--size-4) + var(--size-12) + var(--size-14));
    }

    .state span {
        min-width: 0;
        overflow-wrap: anywhere;
    }

    .setup {
        min-height: var(--size-touch);
        margin-left: auto;
        color: var(--color-accent);
        font-weight: 700;
    }

    .waits {
        color: var(--color-sun);
    }

    .hidden .open {
        opacity: var(--opacity-far);
    }

    .note {
        margin: 0;
        padding: var(--size-4) var(--size-18);
        color: var(--color-quiet);
        font-size: var(--type-14);
        line-height: var(--leading-22);
    }

    .ready {
        --glyph-size: var(--size-32);
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--size-10);
        padding: var(--size-32) var(--size-18);
    }

    .ready h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-19);
        font-weight: 700;
    }

    .ready p {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-14);
        line-height: var(--leading-22);
    }

    .add {
        display: flex;
        flex: none;
        justify-content: center;
        padding-top: var(--size-12);
    }
</style>
