<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import type { Attachment } from "svelte/attachments";
    import { FileActions } from "../../js/app/FileActions";
    import { DroppedFiles } from "../../js/app/files/DroppedFiles";
    import { DropGuard } from "../../js/app/files/DropGuard";
    import { PastedName } from "../../js/app/files/PastedName";
    import { TreeDrag } from "../../js/app/files/TreeDrag";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import type { MenuEntry } from "../../js/app/overlay/Menu";
    import { TreeManager } from "../../js/app/TreeManager";
    import { MenuTarget } from "../../js/app/overlay/MenuTarget";
    import { EntryLook } from "../look/parts/EntryLook";
    import { RowMark } from "./RowMark";
    import type { ShellServices } from "./ShellServices";
    import { TabLook } from "./TabLook";
    import { TabState } from "./TabState";
    import { TargetKinds } from "./TargetKinds";
    import type { TreeLine } from "./TreeLine";
    import TreeSlot from "./TreeSlot.svelte";

    interface Props {
        services: ShellServices;
        repoId: string;
        // Called after a file was opened, so that a sidebar over the page can close.
        onopened?: () => void;
        // Changes the menu of a row. A phone leaves some of it out.
        arrange?: (entries: MenuEntry[]) => MenuEntry[];
        // A row to scroll to and focus. A new object asks again.
        bring?: { path: string };
    }
    let { services, repoId, onopened, arrange = (entries) => entries, bring }: Props = $props();

    // The rows drawn above and below the ones in view.
    const SPARE = 10;

    const { tree, tabs, overlays } = $derived(services);
    const trees = $derived(tree.trees);
    const openFolders = $derived(tree.openFolders);
    const looks = $derived(services.looks.looks);
    const added = $derived(tree.brought);
    const look = $derived($looks[repoId]);
    const tabState = $derived(tabs.state);

    const lines = $derived(
        TreeManager.lines($trees[repoId]?.entries ?? [], $openFolders[repoId] ?? []),
    );
    const selected = $derived.by(() => {
        const tab = $tabState.tabs.find((entry) => entry.id === $tabState.activeId);
        const target = TabState.target(tab);
        return target?.repoId === repoId ? (target.path ?? null) : null;
    });

    let scroller = $state<HTMLDivElement>();
    let top = $state(0);
    let height = $state(0);
    let rowHeight = $state(29);
    let focused = $state<string | null>(null);
    let menuPath = $state<string | null>(null);
    let dropOn = $state<string | null>(null);

    // The one row that Tab reaches.
    const stop = $derived(
        [focused, selected].find((path) => lines.some((line) => line.entry.path === path)) ??
            lines[0]?.entry.path,
    );

    // Only the rows in view are drawn, and the ones that hold the focus or a menu.
    const drawn = $derived.by(() => {
        const first = Math.max(0, Math.floor(top / rowHeight) - SPARE);
        const last = Math.ceil((top + (height || 800)) / rowHeight) + SPARE;
        const rows: { line: TreeLine; at: number }[] = [];
        lines.forEach((line, at) => {
            const path = line.entry.path;
            if ((at >= first && at <= last) || path === stop || path === menuPath) {
                rows.push({ line, at });
            }
        });
        return rows;
    });

    // The height of a row follows the pointer and the width, so it is read from one.
    $effect(() => {
        void [drawn.length, height];
        const row = scroller?.querySelector<HTMLElement>("[role=treeitem]");
        if (row?.offsetHeight) rowHeight = row.offsetHeight;
    });

    // The row of the open file comes into view when the tab changes, not on each refresh.
    let shown: string | null = null;
    $effect(() => {
        const at = lines.findIndex((line) => line.entry.path === selected);
        if (!scroller || at < 0 || shown === selected) return;
        shown = selected;
        const y = at * rowHeight;
        const view = scroller.clientHeight;
        if (view && (y < scroller.scrollTop || y + rowHeight > scroller.scrollTop + view)) {
            scroller.scrollTop = Math.max(0, y - view / 2);
        }
    });

    let brought: { path: string } | undefined;
    $effect(() => {
        if (!bring || bring === brought) return;
        if (!lines.some((line) => line.entry.path === bring.path)) return;
        brought = bring;
        void focus(bring.path);
    });

    // A file that was just added. The focus stays where the person types.
    $effect(() => {
        const wanted = $added;
        if (!scroller || wanted?.repoId !== repoId) return;
        if (!lines.some((line) => line.entry.path === wanted.path)) return;
        untrack(() => {
            added.set(null);
            const at = document.activeElement;
            void bringInto(wanted.path, !at || at === document.body || scroller!.contains(at));
        });
    });

    // The count of the notes below a folder. A folder with none shows no count.
    function detail(line: TreeLine): string {
        const { kind, ignored, note_count } = line.entry;
        if (kind !== "Folder") return "";
        return ignored ? "ignored" : String(note_count || "");
    }

    function markOf(line: TreeLine): RowMark | null {
        const { path, kind } = line.entry;
        if (kind !== "Folder") return RowMark.file(kind);
        return RowMark.folder(look?.folderOf(path) ?? { icon: null, color: null });
    }

    function focus(path: string): Promise<void> {
        return bringInto(path, true);
    }

    async function bringInto(path: string, take: boolean): Promise<void> {
        const at = lines.findIndex((line) => line.entry.path === path);
        if (at < 0 || !scroller) return;
        if (take) focused = path;
        const y = at * rowHeight;
        if (y < scroller.scrollTop) scroller.scrollTop = y;
        const view = scroller.clientHeight;
        if (view && y + rowHeight > scroller.scrollTop + view) {
            scroller.scrollTop = y + rowHeight - view;
        }
        top = scroller.scrollTop;
        if (!take) return;
        await tick();
        scroller.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)?.focus();
    }

    function activate(line: TreeLine, newTab: boolean): void {
        const { entry } = line;
        focused = entry.path;
        if (entry.kind === "Folder") return tree.toggle(repoId, entry.path);
        const kind = TargetKinds.of(entry.kind);
        if (kind) {
            void tabs.open({ kind, repoId, path: entry.path }, { newTab });
        } else {
            void services.api.openExternal(repoId, entry.path);
        }
        onopened?.();
    }

    function keys(event: KeyboardEvent, line: TreeLine, at: number): void {
        if (new MenuBuilder(services).key(event, repoId, line.entry)) return;
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const { entry, depth, open } = line;
        let next: string | undefined;
        if (event.key === "ArrowDown") next = lines[at + 1]?.entry.path;
        else if (event.key === "ArrowUp") next = lines[at - 1]?.entry.path;
        else if (event.key === "Home") next = lines[0]?.entry.path;
        else if (event.key === "End") next = lines.at(-1)?.entry.path;
        else if (event.key === "ArrowRight") {
            if (entry.kind === "Folder" && !open) tree.toggle(repoId, entry.path, true);
            else if (open && lines[at + 1]?.depth > depth) next = lines[at + 1].entry.path;
        } else if (event.key === "ArrowLeft") {
            if (open) tree.toggle(repoId, entry.path, false);
            else next = entry.path.slice(0, Math.max(0, entry.path.lastIndexOf("/")));
        } else return;
        event.preventDefault();
        if (next) void focus(next);
    }

    // The folder that a drop on this row moves into: the folder itself, or the one of the file.
    function folderOf(line: TreeLine): string | null {
        const { path, kind } = line.entry;
        if (kind === "Folder") return path;
        return path.slice(0, Math.max(0, path.lastIndexOf("/"))) || null;
    }

    // The row that is dragged, when a drop in this folder moves it.
    function moving(event: DragEvent, folder: string | null): string | null {
        const row = TreeDrag.shared.in(event.dataTransfer);
        if (row?.repoId !== repoId || !FileActions.canMove(row.path, folder)) return null;
        return row.path;
    }

    // The part of the list below its rows. An event of a row comes here too.
    function isEmptyPart(event: Event): boolean {
        return !(event.target as Element).closest("[role=treeitem]");
    }

    function drag(event: DragEvent, line: TreeLine): void {
        event.dataTransfer?.setData(TreeDrag.TYPE, line.entry.path);
        TreeDrag.shared.start(repoId, line.entry);
    }

    function dragEnd(): void {
        dropOn = null;
        TreeDrag.shared.end();
    }

    // The dragged row stays known: a drop on another part of the window still needs it.
    onDestroy(DropGuard.onEnd(() => (dropOn = null)));

    function over(event: DragEvent, folder: string | null): void {
        const files = DroppedFiles.has(event.dataTransfer);
        if (!files && moving(event, folder) === null) {
            dropOn = null;
            return;
        }
        event.preventDefault();
        if (files) event.dataTransfer!.dropEffect = "copy";
        dropOn = folder ?? "";
    }

    function drop(event: DragEvent, folder: string | null): void {
        const data = event.dataTransfer;
        const from = moving(event, folder);
        dragEnd();
        if (data && DroppedFiles.has(data)) {
            event.preventDefault();
            void add(data, folder);
        } else if (from) {
            event.preventDefault();
            void new FileActions(services).move(repoId, from, folder);
        }
    }

    function paste(event: ClipboardEvent): void {
        const data = event.clipboardData;
        if (!data || !DroppedFiles.has(data)) return;
        event.preventDefault();
        const row = (event.target as Element).closest<HTMLElement>("[data-path]")?.dataset.path;
        const line = lines.find((one) => one.entry.path === row);
        void add(data, line ? folderOf(line) : null, new Date());
    }

    // `pasted` is set for what the clipboard held.
    async function add(data: DataTransfer, folder: string | null, pasted?: Date): Promise<void> {
        // The props change when another repo is opened, and a large folder takes time to read.
        const [repo, actions] = [repoId, new FileActions(services)];
        const files = await DroppedFiles.read(data);
        const named = pasted ? PastedName.of(files, pasted) : files;
        await actions.addIncoming(repo, folder, named);
    }

    // One attachment for each path: a new one would close the open menu on every refresh.
    const menuTargets = new Map<string, Attachment<HTMLElement>>();

    function menu(line: TreeLine): Attachment<HTMLElement> {
        const { path, name, kind } = line.entry;
        const kept = menuTargets.get(path);
        if (kept) return kept;
        const attach = MenuTarget.attach({
            title: EntryLook.label(name),
            detail: TabLook.folders(path),
            kind: EntryLook.icon(kind),
            entries: () => {
                const now = lines.find((other) => other.entry.path === path);
                if (!now) return [];
                menuPath = path;
                return arrange(new MenuBuilder(services).entry(repoId, now.entry));
            },
            overlays,
            onclose: () => (menuPath = null),
        });
        menuTargets.set(path, attach);
        return attach;
    }
</script>

<div
    class="tree"
    role="tree"
    aria-label="Files"
    tabindex="-1"
    bind:this={scroller}
    bind:clientHeight={height}
    data-drop-target={dropOn === "" || undefined}
    onscroll={() => (top = scroller?.scrollTop ?? 0)}
    ondragover={(event) => isEmptyPart(event) && over(event, null)}
    ondragleave={() => (dropOn = null)}
    ondrop={(event) => isEmptyPart(event) && drop(event, null)}
    onpaste={paste}
>
    <div class="rows" role="presentation" style:height="{lines.length * rowHeight}px">
        {#each drawn as { line, at } (line.entry.path)}
            <div class="slot" role="presentation" style:top="{at * rowHeight}px">
                <TreeSlot
                    menu={menu(line)}
                    label={EntryLook.label(line.entry.name)}
                    detail={detail(line)}
                    folder={line.entry.kind === "Folder"}
                    mark={markOf(line)}
                    depth={line.depth}
                    open={line.open}
                    selected={line.entry.path === selected}
                    dropTarget={line.entry.path === dropOn}
                    tabindex={line.entry.path === stop ? 0 : -1}
                    data-path={line.entry.path}
                    aria-posinset={line.position}
                    aria-setsize={line.size}
                    draggable="true"
                    ondragstart={(event) => drag(event, line)}
                    ondragend={dragEnd}
                    ondragover={(event) => over(event, folderOf(line))}
                    ondrop={(event) => drop(event, folderOf(line))}
                    onfocus={() => (focused = line.entry.path)}
                    onclick={(event) => activate(line, event.ctrlKey || event.metaKey)}
                    onauxclick={(event) => event.button === 1 && activate(line, true)}
                    onkeydown={(event) => keys(event, line, at)}
                />
            </div>
        {/each}
    </div>
</div>

<style>
    .tree {
        flex: 1;
        min-height: 0;
        overflow-x: hidden;
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-color: var(--color-hair) transparent;
    }

    .tree[data-drop-target] {
        border-radius: var(--radius-control);
        box-shadow: inset 0 0 0 var(--size-2) var(--color-accent);
    }

    .rows {
        position: relative;
    }

    .slot {
        position: absolute;
        right: 0;
        left: 0;
        display: flex;
    }
</style>
