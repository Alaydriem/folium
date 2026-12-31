<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import type { Attachment } from "svelte/attachments";
    import { FileOrder } from "../../js/app/files/FileOrder";
    import type { FolderInView } from "../../js/app/files/FolderInView";
    import { MenuTarget } from "../../js/app/overlay/MenuTarget";
    import type { Repo } from "../../js/bindings";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { RepoDye } from "../repos/RepoDye";
    import { NotebookMenu } from "../shell/NotebookMenu";
    import type { RepoTree } from "../shell/RepoTree";
    import { RowMark } from "../shell/RowMark";
    import { ShellContext } from "../shell/ShellContext";
    import TreePickBar from "../shell/TreePickBar.svelte";
    import { UnreadEntry } from "../shell/UnreadEntry";
    import { PhoneContext } from "./PhoneContext";
    import PhoneEntries from "./PhoneEntries.svelte";
    import type { PhoneLine } from "./PhoneLine";
    import PhonePath from "./PhonePath.svelte";
    import PhoneRepos from "./PhoneRepos.svelte";
    import { PhoneRowMenus } from "./PhoneRowMenus";
    import ScrollHandle from "./ScrollHandle.svelte";

    interface Props {
        // A file that the list was asked to show. A new object asks again.
        at?: { repoId: string; path: string };
    }
    let { at }: Props = $props();

    // The height of the two lines at the top, as their styles give it.
    const LINES = 110;
    // A folder with more files than this counts the one at the top.
    const BIG = 20;
    const LIT_MS = 1200;
    // The rows that are kept in mind to hold the list in place.
    const SPOTS = 30;

    const services = ShellContext.use();
    const phone = PhoneContext.find()!;
    const { repos } = services.repos;
    const { shown } = services.shown;
    const { open: opened } = services.opened;
    const { trees, openFolders } = services.tree;
    const { state: picked } = services.tree.picks;
    const { looks } = services.looks;

    const listId = $props.id();
    let scroller = $state<HTMLDivElement>();
    let content = $state<HTMLDivElement>();
    let notebooks = $state<ReturnType<typeof PhoneRepos>>();
    let moved = $state(0);
    const views: Record<string, FolderInView | null> = $state({});
    // The open notebook whose row has gone under the lines.
    let inView = $state<string | null>(null);

    // A hidden notebook opens like any other.
    const openRepos = $derived($repos.filter((repo) => !repo.missing && $opened.includes(repo.id)));

    // The files of each open notebook are read. The pins are a small file of their own.
    $effect(() => {
        const open = openRepos;
        const pinned = $shown.filter((repo) => !repo.missing);
        untrack(() => {
            for (const repo of open) {
                if (!$trees[repo.id]) void services.tree.load(repo.id);
            }
            for (const repo of new Set([...open, ...pinned])) {
                if (!$looks[repo.id]) void services.looks.load(repo.id);
            }
        });
    });

    // The trees draw only the rows in view, so they follow each change of the height.
    $effect(() => {
        if (!content || !scroller || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() => untrack(() => moved++));
        observer.observe(content);
        observer.observe(scroller);
        return () => observer.disconnect();
    });

    function find(): void {
        if (!scroller) return;
        const top = scroller.getBoundingClientRect().top;
        let found: string | null = null;
        for (const block of scroller.querySelectorAll<HTMLElement>("[data-block]")) {
            const row = block.querySelector("[data-notebook]")?.parentElement;
            if (!row) continue;
            // The lines take the place of the row once they cover all of it. A part of a pixel
            // does not count.
            const under = row.getBoundingClientRect().bottom - top <= LINES + 1;
            if (under && scroller.scrollTop > 0) found = block.dataset.block!;
        }
        inView = found;
    }

    $effect(() => {
        void [moved, openRepos, $trees, $openFolders];
        untrack(find);
    });

    // A pin of a file that is gone shows nothing. It comes back with the file.
    const pinned = $derived(
        $shown.flatMap((repo) => {
            const pins = repo.missing ? [] : ($looks[repo.id]?.pins ?? []);
            const tree = $trees[repo.id];
            const byPath = tree && new Map(tree.entries.map((entry) => [entry.path, entry]));
            const entries = pins.flatMap((path) =>
                byPath ? (byPath.get(path) ?? []) : [UnreadEntry.of(path)],
            );
            return entries.length ? [{ repoId: repo.id, entries }] : [];
        }),
    );

    // The menu of a file needs the files of its notebook.
    function reach(repoId: string): void {
        if (!$trees[repoId]) void services.tree.load(repoId);
    }

    // A row to scroll to, once the files above it are read.
    let wanted = $state.raw<{ repoId: string; path: string; where: "top" | "middle" } | null>(null);
    let asked: Props["at"];
    $effect.pre(() => {
        const file = at;
        if (file && file !== asked) wanted = { ...file, where: "middle" };
        asked = file ?? asked;
    });
    $effect(() => {
        const next = wanted;
        if (!next) return;
        // A notebook with no files to show is not waited for.
        const repo = $repos.find((one) => one.id === next.repoId);
        if (($repos.length > 0 && (!repo || repo.missing)) || $trees[next.repoId]?.failed) {
            wanted = null;
            return;
        }
        if (!openRepos.every((one) => $trees[one.id])) return;
        const tree = notebooks?.treeOf(next.repoId);
        if (!tree) return;
        const there = !!$trees[next.repoId]?.paths.has(next.path);
        untrack(() => {
            wanted = null;
            // A file that is gone is not waited for.
            if (!there) return;
            services.tree.expandTo(next.repoId, next.path);
            void tick().then(() => tree.show(next.path, next.where));
        });
    });

    // A row near the top of the view, and where it is in the scroller.
    interface Spot {
        repoId: string;
        // Null for the row of the notebook.
        path: string | null;
        top: number;
    }

    let over = $state<HTMLDivElement>();
    let held: Spot[] | null = null;
    let renamed: { repoId: string; from: string; to: string } | null = null;

    // Where the row of a notebook begins and ends in the scroller.
    function notebookAt(repoId: string): { top: number; bottom: number } | null {
        const block = blockOf(repoId);
        const row = block?.querySelector("[data-notebook]")?.parentElement;
        if (!scroller || !block || !row) return null;
        const zero = scroller.getBoundingClientRect().top - scroller.scrollTop;
        return {
            top: block.getBoundingClientRect().top - zero,
            bottom: row.getBoundingClientRect().bottom - zero,
        };
    }

    // The rows from the first one in view on. None at the top of the list, which stays there.
    function spots(): Spot[] {
        if (!scroller || scroller.scrollTop <= 0) return [];
        const at = scroller.scrollTop;
        const y = at + (over ? LINES : 0);
        const found: Spot[] = [];
        for (const { id: repoId } of $repos) {
            const notebook = notebookAt(repoId);
            if (!notebook) continue;
            if (notebook.bottom > y) found.push({ repoId, path: null, top: notebook.top });
            for (const { path, top } of notebooks?.treeOf(repoId)?.rowsFrom(y, SPOTS) ?? []) {
                found.push({ repoId, path, top });
            }
            if (found.length >= SPOTS) break;
        }
        return found;
    }

    function placeOf({ repoId, path }: Spot): number | null {
        if (path === null) return notebookAt(repoId)?.top ?? null;
        const { from, to } = renamed?.repoId === repoId ? renamed : { from: null, to: "" };
        const moved =
            from !== null && (path === from || path.startsWith(`${from}/`))
                ? to + path.slice(from.length)
                : path;
        const tree = notebooks?.treeOf(repoId);
        return tree?.topOf(moved) ?? tree?.topOf(path) ?? null;
    }

    // Keeps the first of these rows that is still there at its place on the screen. `at` is how
    // far the list had scrolled when they were noted.
    function hold(rows: Spot[], at: number): void {
        for (const spot of rows) {
            const top = placeOf(spot);
            if (top === null) continue;
            const shift = top - spot.top;
            // A write stops a fling, so a row that did not move gets none.
            if (Math.abs(shift) < 1) return;
            const { scrollTop, scrollHeight, clientHeight } = scroller!;
            const most = scrollHeight - clientHeight;
            // A list that got shorter at its end has moved by itself.
            const from = most > 0 && scrollTop >= most - 1 ? at : scrollTop;
            scroller!.scrollTop = Math.max(0, from + shift);
            moved++;
            return;
        }
    }

    let last: Record<string, RepoTree> = {};

    // A change of the files is told here before the list draws it. A file that a save moves up
    // does not take the list with it.
    onDestroy(
        services.tree.trees.subscribe((all) => {
            const before = last;
            last = all;
            if (held || wanted) return;
            const found = spots();
            const moved = new Map(
                [...new Set(found.map(({ repoId }) => repoId))].map((repoId) => [
                    repoId,
                    FileOrder.movedUp(before[repoId]?.entries, all[repoId]?.entries),
                ]),
            );
            const rows = found.filter(
                ({ repoId, path }) => path === null || !moved.get(repoId)!.has(path),
            );
            if (rows.length === 0) return;
            held = rows;
            const at = scroller!.scrollTop;
            void tick().then(() => {
                if (held) hold(held, at);
                held = null;
            });
        }),
    );
    // A file that was just added is brought into view, so the list is not held.
    onDestroy(
        services.tree.brought.subscribe((file) => {
            if (file) held = null;
        }),
    );
    onDestroy(
        services.tree.onRenamed((repoId, from, to) => {
            renamed = { repoId, from, to };
            // The rows are held first.
            return () => void tick().then(() => (renamed = null));
        }),
    );

    function openFolder(repoId: string, path: string): void {
        void services.opened.toggle(repoId, true);
        services.tree.toggle(repoId, path, true);
        wanted = { repoId, path, where: "top" };
    }

    function light(row: HTMLElement | null | undefined): void {
        if (!row) return;
        row.setAttribute("data-lit", "");
        setTimeout(() => row.removeAttribute("data-lit"), LIT_MS);
    }

    async function closeFolder(repoId: string, path: string): Promise<void> {
        services.tree.toggle(repoId, path, false);
        await tick();
        notebooks?.treeOf(repoId)?.show(path, "top");
        await tick();
        light(
            scroller?.querySelector<HTMLElement>(
                `[data-repo="${CSS.escape(repoId)}"] [data-path="${CSS.escape(path)}"]`,
            ),
        );
    }

    function blockOf(repoId: string): HTMLElement | null | undefined {
        return scroller?.querySelector<HTMLElement>(`[data-block="${CSS.escape(repoId)}"]`);
    }

    // Scrolls the row of a notebook to `above` px below the top.
    function bring(repoId: string, above: number): void {
        const block = blockOf(repoId);
        if (!scroller || !block) return;
        const from = block.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
        scroller.scrollTop = Math.max(0, scroller.scrollTop + from - above);
        moved++;
    }

    // The line of the notebook takes the place of its row, and its first row is right below.
    function bringNotebook(repoId: string): void {
        const at = notebookAt(repoId);
        if (at) bring(repoId, LINES - (at.bottom - at.top));
    }

    async function closeNotebook(repoId: string): Promise<void> {
        void services.opened.toggle(repoId, false);
        await tick();
        bring(repoId, LINES);
        light(blockOf(repoId)?.querySelector<HTMLElement>("[data-notebook]")?.parentElement);
    }

    // One menu for each line: a new one would close the open menu.
    const notebookMenu = new NotebookMenu(services);
    const notebookTargets = new Map<string, Attachment<HTMLElement>>();
    const rowMenus = new Map<string, PhoneRowMenus>();

    function notebookTarget(repo: Repo): Attachment<HTMLElement> {
        const { id, name } = repo;
        let attach = notebookTargets.get(id);
        if (!attach) {
            attach = MenuTarget.attach({
                title: name,
                entries: () => notebookMenu.entries(id),
                overlays: services.overlays,
            });
            notebookTargets.set(id, attach);
        }
        return attach;
    }

    function folderTarget(repoId: string, path: string): Attachment<HTMLElement> {
        let menus = rowMenus.get(repoId);
        if (!menus) {
            menus = new PhoneRowMenus(
                services,
                () => repoId,
                (wanted) => $trees[repoId]?.entries.find((entry) => entry.path === wanted),
            );
            rowMenus.set(repoId, menus);
        }
        const entry = $trees[repoId]!.entries.find((one) => one.path === path)!;
        return menus.of(entry);
    }

    function nameOf(path: string): string {
        return path.slice(path.lastIndexOf("/") + 1);
    }

    // The notebook and the folders of a path, each a button that brings it to the top.
    function namesOf(repo: Repo, folders: string[]) {
        return [
            { key: repo.id, text: repo.name, onpick: () => bringNotebook(repo.id) },
            ...folders.map((path) => ({
                key: `${repo.id}\n${path}`,
                text: nameOf(path),
                onpick: () => notebooks?.treeOf(repo.id)?.show(path, "top"),
            })),
        ];
    }

    const top = $derived.by(() => {
        const repo = openRepos.find((one) => one.id === inView);
        if (!repo) return null;
        const view = views[repo.id];
        if (!view || !$trees[repo.id]?.paths.has(view.path)) {
            const line: PhoneLine = {
                key: repo.id,
                name: repo.name,
                detail: "",
                tile: { color: RepoDye.of(repo.settings), icon: RepoDye.icon(repo.settings) },
                menu: notebookTarget(repo),
                onclose: () => void closeNotebook(repo.id),
            };
            return { names: [], line };
        }
        const { path, above, files, cut } = view;
        const line: PhoneLine = {
            key: `${repo.id}\n${path}`,
            name: nameOf(path),
            detail: files > BIG && !cut ? `${view.at} of ${files}` : "",
            mark: RowMark.folder($looks[repo.id]?.folderOf(path) ?? { icon: null, color: null }),
            menu: folderTarget(repo.id, path),
            onclose: () => void closeFolder(repo.id, path),
        };
        return { names: namesOf(repo, above), line };
    });

    // The folders of the file that was asked for, which show before the list has scrolled.
    const fileNames = $derived.by(() => {
        const repo = at && $repos.find((one) => one.id === at.repoId);
        if (!at || !repo) return [];
        const parts = at.path.split("/").slice(0, -1);
        return namesOf(
            repo,
            parts.map((_, index) => parts.slice(0, index + 1).join("/")),
        );
    });

    const back = () => void phone.back();
</script>

<section class="files" aria-label="Files">
    <div class="scroller" id={listId} data-scroller bind:this={scroller} onscroll={() => moved++}>
        <div class={["content", { picking: $picked.repoId !== null }]} bind:this={content}>
            <div class="head" inert={!!top} aria-hidden={!!top} {@attach services.drag?.bar}>
                <PhoneTop kind="home" title="Notebooks" onback={at ? back : undefined}>
                    {#snippet end()}
                        <RoundButton aria-label="Search" onclick={() => services.search()} />
                        <RoundButton
                            aria-label="Settings"
                            onclick={() => services.openSettings(null)}
                        >
                            {#snippet icon()}<Glyph name="settings" />{/snippet}
                        </RoundButton>
                    {/snippet}
                </PhoneTop>
                {#if fileNames.length > 0}
                    <PhonePath label="Folders of the file" names={fileNames} here />
                {/if}
            </div>
            {#if pinned.length > 0}
                <div class="pinned">
                    <RowGroup label="Pinned">
                        {#each pinned as { repoId, entries } (repoId)}
                            <div
                                class="pins"
                                role="presentation"
                                onpointerdown={() => reach(repoId)}
                            >
                                <PhoneEntries
                                    {repoId}
                                    {entries}
                                    detail={() => ""}
                                    mark={(entry) =>
                                        RowMark.pinned(
                                            entry.kind,
                                            $looks[repoId]!.folderOf(entry.path),
                                            entry.name,
                                        )}
                                    onfolder={(path) => openFolder(repoId, path)}
                                />
                            </div>
                        {/each}
                    </RowGroup>
                </div>
            {/if}
            <PhoneRepos
                bind:this={notebooks}
                outer={scroller ?? null}
                {moved}
                inset={LINES}
                onview={(repoId, view) => (views[repoId] = view)}
            />
        </div>
    </div>
    <TreePickBar />
    <!-- Always below the lines, so it is never under the status bar. -->
    <ScrollHandle scroller={scroller ?? null} top={LINES} />
    {#if top}
        <div class="over" bind:this={over} {@attach services.drag?.bar}>
            <PhonePath
                label="Path"
                names={top.names}
                line={top.line}
                onback={at ? back : undefined}
                onsearch={() => services.search()}
            />
        </div>
    {/if}
</section>

<style>
    .files {
        position: relative;
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--color-surface);
    }

    .scroller {
        flex: 1;
        min-height: 0;
        overflow-x: hidden;
        overflow-y: auto;
        overflow-anchor: none;
    }

    .content {
        display: flex;
        flex-direction: column;
        padding: 0 var(--size-18) var(--size-24);
    }

    /* Room for the bar that lies over the end of the list. */
    .picking {
        padding-bottom: calc(var(--size-24) + 2 * var(--size-56));
    }

    .head {
        display: flex;
        flex: none;
        flex-direction: column;
        padding: 0 var(--size-8);
    }

    .pinned {
        flex: none;
        padding: var(--size-12) var(--size-8);
    }

    .pins {
        display: contents;
    }

    .over {
        position: absolute;
        top: 0;
        right: 0;
        left: 0;
        display: flex;
        flex-direction: column;
        padding: 0 var(--size-18);
        background: var(--color-surface);
    }

    /* The row that was just closed. */
    .files :global([data-lit]) {
        background: var(--color-accent-wash);
        color: var(--color-accent);
    }
</style>
