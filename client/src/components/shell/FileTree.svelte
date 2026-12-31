<script module lang="ts">
    // Takes the place of the picture that the browser draws for a drag. It is loaded before the
    // first drag, or the browser draws its own.
    const blank = new Image();
    blank.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
</script>

<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import type { Attachment } from "svelte/attachments";
    import { SvelteSet } from "svelte/reactivity";
    import { FileActions } from "../../js/app/FileActions";
    import { DroppedFiles } from "../../js/app/files/DroppedFiles";
    import { DropGuard } from "../../js/app/files/DropGuard";
    import type { DragView } from "../../js/app/files/DragView";
    import { EdgeScroll } from "../../js/app/files/EdgeScroll";
    import { FingerDrag } from "../../js/app/files/FingerDrag";
    import type { FingerList } from "../../js/app/files/FingerList";
    import { FileOrder } from "../../js/app/files/FileOrder";
    import { FolderCut } from "../../js/app/files/FolderCut";
    import { FolderInView } from "../../js/app/files/FolderInView";
    import type { FolderRow } from "../../js/app/files/FolderRow";
    import { FolderWait } from "../../js/app/files/FolderWait";
    import { HiddenFolders } from "../../js/app/files/HiddenFolders";
    import { OtherFiles } from "../../js/app/files/OtherFiles";
    import { PastedName } from "../../js/app/files/PastedName";
    import { TreeDrag } from "../../js/app/files/TreeDrag";
    import { TreePickActions } from "../../js/app/files/TreePickActions";
    import { TreePicks } from "../../js/app/files/TreePicks";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { Menu, MENU_DIVIDER, type MenuEntry } from "../../js/app/overlay/Menu";
    import { TreeManager } from "../../js/app/TreeManager";
    import { MenuTarget } from "../../js/app/overlay/MenuTarget";
    import { EntryLook } from "../look/parts/EntryLook";
    import { PhoneContext } from "../phone/PhoneContext";
    import FileRow from "../look/rows/FileRow.svelte";
    import LeftOutRow from "./LeftOutRow.svelte";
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
        // The scroller of a list that holds several trees, null until it is there. The tree
        // then does not scroll by itself.
        outer?: HTMLElement | null;
        // Changes when that list scrolls or its height changes.
        moved?: number;
        // Takes a key that leads out of this tree.
        onedge?: (to: "row" | "next" | "first" | "last") => void;
        // The name of the tree for a screen reader.
        label?: string;
        // Opens a folder with many files short.
        short?: boolean;
        // Takes the folder at the top of the view, each time the answer changes.
        onview?: (view: FolderInView | null) => void;
        // The height in px of what lies over the top of the list.
        inset?: number;
        // Scrolls to the open file when the tab changes.
        follow?: boolean;
        // Gives each folder an arrow that shows whether it is open.
        arrows?: boolean;
    }
    let {
        services,
        repoId,
        onopened,
        arrange = (entries) => entries,
        bring,
        outer,
        moved = 0,
        onedge,
        label = "Files",
        short = false,
        onview,
        inset = 0,
        follow = true,
        arrows = false,
    }: Props = $props();

    const flat = $derived(outer !== undefined);

    // The rows drawn above and below the ones in view.
    const SPARE = 10;

    const { tree, tabs, overlays } = $derived(services);
    const trees = $derived(tree.trees);
    const openFolders = $derived(tree.openFolders);
    const othersShown = $derived(tree.others.folders);
    const picked = $derived(tree.picks.state);
    const picking = $derived($picked.repoId === repoId);
    const pickActions = $derived(new TreePickActions(services));
    const revealedFolders = $derived(tree.hidden.revealed);
    const looks = $derived(services.looks.looks);
    const added = $derived(tree.brought);
    const look = $derived($looks[repoId]);
    const tabState = $derived(tabs.state);
    const marked = $derived(tree.marked);
    const { value: order } = FileOrder;

    const entries = $derived($trees[repoId]?.entries ?? []);
    const lines = $derived(
        TreeManager.lines(
            entries,
            $openFolders[repoId] ?? [],
            $othersShown[repoId],
            look?.hidden,
            $revealedFolders[repoId],
            $order,
        ),
    );
    const selected = $derived.by(() => {
        if ($marked?.repoId === repoId) return $marked.path;
        const tab = $tabState.tabs.find((entry) => entry.id === $tabState.activeId);
        const target = TabState.target(tab);
        return target?.repoId === repoId ? (target.path ?? null) : null;
    });

    // The big folders that show all their files. A folder leaves when it is closed.
    const whole = new SvelteSet<string>();
    $effect(() => {
        const open = new Set($openFolders[repoId]);
        untrack(() => {
            for (const folder of whole) if (folder && !open.has(folder)) whole.delete(folder);
        });
    });

    // A folder that is renamed or moved still shows all files.
    onDestroy(
        untrack(() => services.tree).onRenamed((repo, from, to) => {
            if (repo !== repoId) return;
            for (const folder of [...whole]) {
                if (folder !== from && !folder.startsWith(`${from}/`)) continue;
                whole.add(to + folder.slice(from.length));
            }
        }),
    );

    const rows: FolderRow[] = $derived(
        OtherFiles.rows(
            HiddenFolders.rows(
                short ? FolderCut.rows(lines, whole, selected) : lines.map((line) => ({ line })),
                entries,
                look?.hidden ?? new Set(),
                $revealedFolders[repoId] ?? new Set(),
            ),
            entries,
            $othersShown[repoId] ?? [],
        ),
    );

    // A folder that was opened for the marked or the open file stays whole after another one is.
    $effect(() => {
        const folder = short ? FolderCut.opened(lines, selected) : null;
        if (folder !== null) untrack(() => whole.add(folder));
    });

    const filePaths = () => rows.flatMap((row) => ("line" in row ? [row.line.entry.path] : []));

    // A closed folder or a sync takes rows out of the list, and they are no longer picked.
    $effect(() => {
        if (!picking) return;
        const paths = filePaths();
        untrack(() => tree.picks.keep(repoId, paths));
    });
    onDestroy(() => {
        if (picking) tree.picks.clear();
    });

    function isPicked(path: string): boolean {
        return picking && TreePicks.has($picked.paths, path);
    }

    // What a row is known by. A row for more files ends in "/", which no path does, and the row
    // for the files that Folium cannot open and the one for hidden folders have two of them.
    function keyOf(row: FolderRow): string {
        if ("line" in row) return row.line.entry.path;
        if ("more" in row) return `${row.folder}/`;
        return "others" in row ? `${row.folder}//others` : `${row.folder}//hidden`;
    }

    // The key of the next row that takes the focus, from `from` on. The keys pass the rows for
    // what the list leaves out.
    function rowFrom(from: number, step: 1 | -1): string | undefined {
        for (let at = from; at >= 0 && at < rows.length; at += step) {
            const row = rows[at];
            if ("line" in row || "more" in row) return keyOf(row);
        }
    }

    function indexOf(key: string | null): number {
        return rows.findIndex((row) => keyOf(row) === key);
    }

    let scroller = $state<HTMLDivElement>();
    let top = $state(0);
    let height = $state(0);
    let rowHeight = $state(29);
    let focused = $state<string | null>(null);
    let menuPath = $state<string | null>(null);
    let dropOn = $state<string | null>(null);
    // The row of this list that is dragged. The browser forgets a drag whose row is gone.
    let held = $state<string | null>(null);
    // The row that a finger holds and has not moved yet.
    let lifted = $state<string | null>(null);
    let finger: FingerDrag | null = null;
    // Takes the back button from a drag that is over.
    let unback: (() => void) | undefined;
    const phoneShell = PhoneContext.find();
    const dragView = TreeDrag.shared.view;
    // The folder that a drop of the dragged row moves into. The row of the notebook is not here.
    const taking = $derived(
        $dragView?.repoId === repoId && !$dragView.over ? $dragView.to : undefined,
    );
    let waiting: FolderWait | undefined;
    const edge = new EdgeScroll();

    // The one row that Tab reaches.
    const stop = $derived([focused, selected].find((key) => indexOf(key) >= 0) ?? rowFrom(0, 1));

    const firstInView = $derived(Math.floor((top + inset) / rowHeight));
    const atTop = $derived(onview ? FolderInView.of(rows, firstInView) : null);

    let told = "null";
    function tell(answer: FolderInView | null): void {
        const text = JSON.stringify(answer);
        if (text === told) return;
        told = text;
        onview?.(answer);
    }
    $effect(() => {
        const answer = atTop;
        untrack(() => tell(answer));
    });
    onDestroy(() => tell(null));

    // Only the rows in view are drawn, and the ones that hold the focus, a menu or a drag.
    const drawn = $derived.by(() => {
        const first = Math.max(0, Math.floor(top / rowHeight) - SPARE);
        const last = Math.ceil((top + (height || 800)) / rowHeight) + SPARE;
        const out: { row: FolderRow; key: string; at: number }[] = [];
        rows.forEach((row, at) => {
            const key = keyOf(row);
            const kept = key === stop || key === menuPath || key === held;
            if ((at >= first && at <= last) || kept) {
                out.push({ row, key, at });
            }
        });
        return out;
    });

    // The element that scrolls the rows.
    function box(): HTMLElement | null | undefined {
        return flat ? outer : scroller;
    }

    // Where the rows of this tree begin in that element.
    function offset(): number {
        if (!flat || !outer || !scroller) return 0;
        return (
            scroller.getBoundingClientRect().top -
            outer.getBoundingClientRect().top +
            outer.scrollTop
        );
    }

    function measure(): void {
        const at = box();
        if (!at) return;
        top = at.scrollTop - offset();
        if (flat) height = at.clientHeight;
    }

    $effect(() => {
        void [moved, rows.length, outer, scroller];
        if (flat) untrack(measure);
    });

    // The height of a row follows the pointer and the width, so it is read from one.
    $effect(() => {
        void [drawn.length, height];
        const row = scroller?.querySelector<HTMLElement>("[role=treeitem], .left-out");
        if (row?.offsetHeight) rowHeight = row.offsetHeight;
    });

    // The row of the open file comes into view when the tab changes, not on each refresh.
    let shown: unknown = null;
    $effect(() => {
        const at = indexOf(selected);
        // A file that is pointed at again comes into view again.
        const wanted = $marked?.repoId === repoId ? $marked : selected;
        const list = box();
        if (!follow || !scroller || !list || at < 0 || shown === wanted) return;
        shown = wanted;
        const y = offset() + at * rowHeight;
        const view = list.clientHeight;
        if (view && (y < list.scrollTop || y + rowHeight > list.scrollTop + view)) {
            list.scrollTop = Math.max(0, y - view / 2);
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
            void bringInto(wanted.path, !at || at === document.body || box()!.contains(at));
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
        // With arrows each row has an icon, so the sign takes its place and no name moves.
        if (arrows && isPicked(path)) return new RowMark("check", "var(--color-accent)");
        // With arrows, a note has its icon too, so that all names stand in one line.
        if (arrows && kind === "Note") return new RowMark("note", "var(--color-soft)");
        // Without arrows a text file has no icon, as a note.
        if (kind === "Text" && !arrows) return null;
        if (kind !== "Folder") return RowMark.file(kind, line.entry.name);
        return RowMark.folder(look?.folderOf(path) ?? { icon: null, color: null });
    }

    function focus(key: string): Promise<void> {
        return bringInto(key, true);
    }

    // Opens the folder of a row that the cut leaves out.
    function uncut(path: string): void {
        if (indexOf(path) < 0 && lines.some((line) => line.entry.path === path)) {
            whole.add(FolderCut.parent(path));
        }
    }

    // Scrolls a row to the top of the view, below what lies over it, or to the middle.
    export function show(path: string, where: "top" | "middle"): void {
        uncut(path);
        // The list has its new height only after this.
        void tick().then(() => {
            const at = indexOf(path);
            const list = box();
            if (at < 0 || !scroller || !list) return;
            const above = where === "top" ? inset : (list.clientHeight - rowHeight) / 2;
            list.scrollTop = Math.max(0, offset() + at * rowHeight - above);
            measure();
        });
    }

    // The rows from the one at `y` px of the scroller on, each with its own place in it.
    export function rowsFrom(y: number, most: number): { path: string; top: number }[] {
        const start = offset();
        const first = Math.max(0, Math.floor((y - start) / rowHeight));
        return rows
            .slice(first, first + most)
            .map((row, at) => ({ path: keyOf(row), top: start + (first + at) * rowHeight }));
    }

    // Where a row is in the scroller, or null when it is not in the list.
    export function topOf(path: string): number | null {
        const at = indexOf(path);
        return at < 0 ? null : offset() + at * rowHeight;
    }

    // Gives the focus to the first or the last row. False for a tree with no rows.
    export function focusEnd(last: boolean): boolean {
        const key = last ? rowFrom(rows.length - 1, -1) : rowFrom(0, 1);
        if (key !== undefined) void focus(key);
        return key !== undefined;
    }

    async function bringInto(path: string, take: boolean): Promise<void> {
        uncut(path);
        const at = indexOf(path);
        const list = box();
        if (at < 0 || !scroller || !list) return;
        if (take) focused = path;
        const y = offset() + at * rowHeight;
        // A row under what lies over the top is not in view.
        if (y - inset < list.scrollTop) list.scrollTop = Math.max(0, y - inset);
        const view = list.clientHeight;
        if (view && y + rowHeight > list.scrollTop + view) {
            // A row that was just uncut is below the height that the list still has.
            await tick();
            list.scrollTop = y + rowHeight - view;
        }
        measure();
        if (!take) return;
        await tick();
        scroller.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)?.focus();
    }

    // The arrow of a folder and the room before it. A tap there opens the folder while rows are
    // picked.
    function onArrow(event: MouseEvent): boolean {
        if ((event.target as Element).closest(".arrow")) return true;
        const arrow = (event.currentTarget as Element).querySelector(".arrow");
        const right = arrow?.getBoundingClientRect().right ?? 0;
        return right > 0 && event.clientX <= right;
    }

    // A pointer picks with Shift and with Ctrl, and a finger once something is picked. A key
    // that works a row opens it.
    function press(event: MouseEvent, line: TreeLine): void {
        const { path, kind } = line.entry;
        const { picks } = tree;
        const command = event.ctrlKey || event.metaKey;
        const finger = services.platform.mobile || (event as PointerEvent).pointerType === "touch";
        if (event.detail > 0 && (event.shiftKey || command)) {
            focused = path;
            if (event.shiftKey) picks.extend(repoId, filePaths(), path);
            else picks.toggle(repoId, path);
            return;
        }
        if (finger && $picked.repoId !== null && !(kind === "Folder" && onArrow(event))) {
            if (picking) picks.toggle(repoId, path);
            else overlays.toast.show("Select files of one notebook at a time.");
            return;
        }
        // A folder that is opened to pick more leaves the picked rows as they are.
        if (kind !== "Folder") picks.clear();
        picks.start(repoId, path);
        activate(line, command);
    }

    function activate(line: TreeLine, newTab: boolean): void {
        const { entry } = line;
        focused = entry.path;
        tree.clearMark();
        if (entry.kind === "Folder") return tree.toggle(repoId, entry.path);
        if (entry.kind === "Other") return;
        const kind = TargetKinds.of(entry.kind);
        if (kind) {
            void tabs.open({ kind, repoId, path: entry.path }, { newTab });
        } else {
            void services.api.openExternal(repoId, entry.path);
        }
        onopened?.();
    }

    // Shows all files of a folder. The focus goes to the first one that was not there.
    async function showAll(folder: string, key: string, at: number): Promise<void> {
        const take = document.activeElement?.getAttribute("data-path") === key;
        whole.add(folder);
        const row = rows[at];
        if (take && row) await focus(keyOf(row));
    }

    function moreKeys(event: KeyboardEvent, at: number, folder: string): void {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        let next: string | undefined;
        if (event.key === "Enter") void showAll(folder, keyOf(rows[at]), at);
        else if (event.key === "ArrowDown") next = rowFrom(at + 1, 1);
        else if (event.key === "ArrowUp") next = rowFrom(at - 1, -1);
        else if (event.key === "Home") next = rowFrom(0, 1);
        else if (event.key === "End") next = rowFrom(rows.length - 1, -1);
        else if (event.key !== "ArrowLeft") return;
        event.preventDefault();
        if (onedge && event.key === "Home") return onedge("first");
        if (onedge && event.key === "End") return onedge("last");
        if (next) void focus(next);
        else if (event.key === "ArrowDown") onedge?.("next");
        else if (event.key === "ArrowLeft") {
            if (folder) void focus(folder);
            else onedge?.("row");
        }
    }

    function keys(event: KeyboardEvent, line: TreeLine, at: number): void {
        // The bar of the picked rows takes these keys.
        if (picking && (event.key === "Delete" || event.key === "Escape")) return;
        if (new MenuBuilder(services).key(event, repoId, line.entry)) return;
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const { entry, depth, open } = line;
        let next: string | undefined;
        if (event.key === "ArrowDown") next = rowFrom(at + 1, 1);
        else if (event.key === "ArrowUp") next = rowFrom(at - 1, -1);
        else if (event.key === "Home") next = rowFrom(0, 1);
        else if (event.key === "End") next = rowFrom(rows.length - 1, -1);
        else if (event.key === "ArrowRight") {
            if (entry.kind === "Folder" && !open) tree.toggle(repoId, entry.path, true);
            else if (open) {
                const key = rowFrom(at + 1, 1);
                const below = rows[indexOf(key ?? null)];
                const deeper = below && ("line" in below ? below.line.depth : below.depth) > depth;
                if (deeper) next = key;
            }
        } else if (event.key === "ArrowLeft") {
            if (open) tree.toggle(repoId, entry.path, false);
            else next = entry.path.slice(0, Math.max(0, entry.path.lastIndexOf("/")));
        } else return;
        event.preventDefault();
        if (onedge && event.key === "Home") return onedge("first");
        if (onedge && event.key === "End") return onedge("last");
        if (next) void focus(next);
        else if (event.key === "ArrowDown") onedge?.("next");
        else if (event.key === "ArrowUp") onedge?.("row");
        else if (event.key === "ArrowLeft" && !open && depth === 0) onedge?.("row");
    }

    // The folder that a drop on this row moves into: the folder itself, or the one of the file.
    function folderOf(line: TreeLine): string | null {
        const { path, kind } = line.entry;
        if (kind === "Folder") return path;
        return path.slice(0, Math.max(0, path.lastIndexOf("/"))) || null;
    }

    // As `folderOf`, for the path of a row. The key of a row that is no entry holds its folder
    // before the "/" that ends it, or before "//".
    function folderAt(path: string): string | null {
        const end = path.indexOf("//");
        if (end >= 0) return path.slice(0, end) || null;
        if (path.endsWith("/")) return path.slice(0, -1) || null;
        const line = lines.find((one) => one.entry.path === path);
        return line ? folderOf(line) : null;
    }

    // The row that is dragged, when a drop in this folder moves it.
    function moving(event: DragEvent, folder: string | null): string | null {
        const row = TreeDrag.shared.in(event.dataTransfer);
        if (row?.repoId !== repoId || !FileActions.canMove(row.path, folder)) return null;
        return row.path;
    }

    // The part of the list below its rows. An event of a row comes here too.
    function isEmptyPart(event: Event): boolean {
        return !(event.target as Element).closest("[role=treeitem], .left-out");
    }

    // In a list that scrolls the browser takes the middle button for a scroll of its own, and
    // the row would hear no press.
    function still(event: MouseEvent): void {
        if (event.button === 1) event.preventDefault();
    }

    // A finger lifts a row itself, so the browser starts no drag of its own for it.
    function grab(event: PointerEvent): void {
        (event.currentTarget as HTMLElement).draggable = event.pointerType === "mouse";
    }

    function drag(event: DragEvent, line: TreeLine): void {
        event.dataTransfer?.setData(TreeDrag.TYPE, line.entry.path);
        event.dataTransfer?.setDragImage?.(blank, 0, 0);
        const { path } = line.entry;
        const count = pickActions.isOneOf(repoId, path) ? pickActions.entries().length : 1;
        TreeDrag.shared.start(repoId, line.entry, "mouse", count);
        held = line.entry.path;
    }

    function dragEnd(): void {
        dropOn = null;
        held = null;
        waiting?.stop();
        edge.stop();
        TreeDrag.shared.end();
    }

    // Ends what a finger holds.
    function put(): void {
        finger = null;
        lifted = null;
        unback?.();
        unback = undefined;
        dragEnd();
    }

    const fingers: FingerList = {
        get repoId() {
            return repoId;
        },
        // A finger that picks rows drags none.
        entry: (path) =>
            picking ? undefined : lines.find((one) => one.entry.path === path)?.entry,
        folderAt,
        lift: (path, drag) => {
            finger = drag;
            lifted = held = path;
        },
        carry: (drag) => {
            lifted = null;
            unback = phoneShell?.over(() => drag.cancel());
        },
        aim,
        scroll: scrollAt,
        take: (into) => {
            const from = held;
            const moves = from !== null && into !== undefined;
            if (moves) waiting?.drop(into);
            put();
            if (moves) void new FileActions(services).move(repoId, from, into);
        },
        put,
    };

    // A sync can take the dragged row away, and no event of the browser says so.
    $effect(() => {
        if (held === null || rows.some((row) => keyOf(row) === held)) return;
        untrack(put);
    });

    // A finger that rests has another row under it after a scroll or a folder that opened.
    $effect(() => {
        void [rows, top];
        untrack(() => finger?.again());
    });

    // The dragged row stays known: a drop on another part of the window still needs it.
    onDestroy(
        DropGuard.onEnd(() => {
            dropOn = null;
            edge.stop();
        }),
    );
    onDestroy(() => {
        waiting?.stop();
        edge.stop();
    });

    // Tells the label and the wait where a row of this notebook is held.
    function aim(
        x: number,
        y: number,
        folder: string | null | undefined,
        over?: DragView["over"],
    ): void {
        const row = TreeDrag.shared.current;
        if (row?.repoId !== repoId) return;
        const takes = folder !== undefined && FileActions.canMove(row.path, folder);
        TreeDrag.shared.at(x, y, takes ? folder : undefined, over);
        waiting ??= new FolderWait(services.tree, repoId);
        // The row of the notebook and the bar are off the list. The dragged folder opens
        // nothing of its own.
        if (over || folder === undefined) return waiting.over(null);
        const own = folder === row.path || folder?.startsWith(`${row.path}/`);
        waiting.over(own ? FolderCut.parent(row.path) || null : folder);
    }

    // A way from one row to another is not a way out.
    function leave(event: DragEvent): void {
        dropOn = null;
        const next = event.relatedTarget as Node | null;
        if (!scroller?.contains(next)) waiting?.over(null);
    }

    // The list that holds the dragged row scrolls, also when the pointer is beside its rows.
    function scrollAt(x: number, y: number): void {
        const list = box();
        if (held === null || !list) return;
        const { left, right } = list.getBoundingClientRect();
        if (x < left || x > right) edge.stop();
        else edge.at(list, y, inset);
    }

    function over(event: DragEvent, folder: string | null): void {
        const files = DroppedFiles.has(event.dataTransfer);
        if (!files && TreeDrag.shared.in(event.dataTransfer)) {
            aim(event.clientX, event.clientY, folder);
        }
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
        const row = TreeDrag.shared.in(data);
        // The rows can move under a resting pointer, so the folder that was named counts.
        const named = row ? TreeDrag.shared.to : undefined;
        const into = named === undefined ? folder : named;
        const from = moving(event, into);
        if (from) waiting?.drop(into);
        dragEnd();
        if (data && DroppedFiles.has(data)) {
            event.preventDefault();
            void add(data, folder);
        } else if (from) {
            event.preventDefault();
            void pickActions.drop(repoId, from, into);
        }
    }

    function paste(event: ClipboardEvent): void {
        const data = event.clipboardData;
        if (!data || !DroppedFiles.has(data)) return;
        event.preventDefault();
        const row = (event.target as Element).closest<HTMLElement>("[data-path]")?.dataset.path;
        void add(data, row === undefined ? null : folderAt(row), new Date());
    }

    // `pasted` is set for what the clipboard held.
    async function add(data: DataTransfer, folder: string | null, pasted?: Date): Promise<void> {
        // The props change when another repo is opened, and a large folder takes time to read.
        const [repo, actions] = [repoId, new FileActions(services)];
        const files = await DroppedFiles.read(data);
        const named = pasted ? PastedName.of(files, pasted) : files;
        await actions.addIncoming(repo, folder, named);
    }

    // The menu of one of several picked rows is for all of them.
    function pickedMenu(): MenuEntry[] {
        const items = `${pickActions.entries().length} items`;
        return [
            { label: `Move ${items}...`, icon: "folder", pick: () => void pickActions.move() },
            { label: "Clear selection", icon: "close", pick: () => tree.picks.clear() },
            MENU_DIVIDER,
            {
                label: `Delete ${items}`,
                icon: "trash",
                hint: "Del",
                danger: true,
                pick: () => void pickActions.delete(),
            },
        ];
    }

    // The menu of a row, with the line that picks it before "Move to...".
    function rowMenu(entry: TreeLine["entry"]): MenuEntry[] {
        const lines = MenuBuilder.inFiles(new MenuBuilder(services).entry(repoId, entry));
        const at = lines.findIndex((one) => Menu.isItem(one) && one.label === "Move to...");
        const select: MenuEntry = {
            label: isPicked(entry.path) ? "Deselect" : "Select",
            icon: "select",
            hint: `${services.platform.mac ? "Cmd" : "Ctrl"}+click`,
            pick: () => tree.picks.toggle(repoId, entry.path),
        };
        return at < 0 ? [...lines, select] : lines.toSpliced(at, 0, select);
    }

    // One attachment for each path: a new one would close the open menu on every refresh.
    const menuTargets = new Map<string, Attachment<HTMLElement>>();

    function menu(line: TreeLine): Attachment<HTMLElement> {
        const { path, name, kind } = line.entry;
        const kept = menuTargets.get(path);
        if (kept) return kept;
        const attach = MenuTarget.attach({
            get title() {
                return pickActions.isOneOf(repoId, path)
                    ? `${pickActions.entries().length} selected`
                    : EntryLook.label(name);
            },
            get detail() {
                return pickActions.isOneOf(repoId, path) ? undefined : TabLook.folders(path);
            },
            kind: EntryLook.icon(kind),
            entries: () => {
                const now = lines.find((other) => other.entry.path === path);
                if (!now) return [];
                menuPath = path;
                return arrange(
                    pickActions.isOneOf(repoId, path) ? pickedMenu() : rowMenu(now.entry),
                );
            },
            overlays,
            onclose: () => (menuPath = null),
            lift: new FingerDrag(fingers, path),
        });
        menuTargets.set(path, attach);
        return attach;
    }
</script>

<svelte:window ondragover={(event) => scrollAt(event.clientX, event.clientY)} />

<div
    class={["tree", { flat, empty: rows.length === 0 }]}
    role="tree"
    aria-label={label}
    aria-multiselectable="true"
    tabindex="-1"
    data-repo={repoId}
    bind:this={scroller}
    bind:clientHeight={() => height, (own) => !flat && (height = own)}
    data-drop-target={dropOn === "" || taking === null || undefined}
    onscroll={() => !flat && measure()}
    ondragover={(event) => isEmptyPart(event) && over(event, null)}
    ondragleave={leave}
    ondrop={(event) => isEmptyPart(event) && drop(event, null)}
    onpaste={paste}
>
    <div class="rows" role="presentation" style:height="{rows.length * rowHeight}px">
        {#each drawn as { row, key, at } (key)}
            <div class="slot" role="presentation" style:top="{at * rowHeight}px">
                {#if "line" in row}
                    {const line = $derived(row.line)}
                    <TreeSlot
                        {arrows}
                        menu={menu(line)}
                        label={EntryLook.label(line.entry.name)}
                        detail={detail(line)}
                        folder={line.entry.kind === "Folder"}
                        mark={markOf(line)}
                        depth={line.depth}
                        open={line.open}
                        selected={picking
                            ? isPicked(line.entry.path)
                            : line.entry.path === selected}
                        dropTarget={line.entry.path === dropOn || line.entry.path === taking}
                        takes={line.entry.path === taking}
                        tabindex={line.entry.path === stop ? 0 : -1}
                        data-path={line.entry.path}
                        aria-posinset={line.position}
                        aria-setsize={line.size}
                        class={[
                            line.entry.kind === "Other" && "quiet",
                            look?.isHidden(line.entry.path) && "veiled",
                            line.entry.path === lifted
                                ? "lifted"
                                : line.entry.path === held && "moving",
                        ]}
                        onpointerdown={grab}
                        onmousedown={still}
                        ondragstart={(event) => drag(event, line)}
                        ondragend={dragEnd}
                        ondragover={(event) => over(event, folderOf(line))}
                        ondrop={(event) => drop(event, folderOf(line))}
                        onfocus={() => (focused = line.entry.path)}
                        onclick={(event) => press(event, line)}
                        onauxclick={(event) => event.button === 1 && activate(line, true)}
                        onkeydown={(event) => keys(event, line, at)}
                    />
                {:else if "others" in row}
                    {const folder = $derived(row.folder || null)}
                    <LeftOutRow
                        {arrows}
                        kind="file"
                        count={row.others}
                        shown={row.shown}
                        depth={row.depth}
                        data-path={key}
                        ontoggle={() => tree.others.toggle(repoId, row.folder)}
                        ondragover={(event) => over(event, folder)}
                        ondrop={(event) => drop(event, folder)}
                    />
                {:else if "hidden" in row}
                    {const folder = $derived(row.folder || null)}
                    <LeftOutRow
                        {arrows}
                        kind="folder"
                        count={row.hidden.length}
                        shown={row.shown}
                        depth={row.depth}
                        data-path={key}
                        ontoggle={() =>
                            row.shown
                                ? tree.hidden.conceal(repoId, row.hidden)
                                : tree.hidden.reveal(repoId, row.hidden)}
                        ondragover={(event) => over(event, folder)}
                        ondrop={(event) => drop(event, folder)}
                    />
                {:else}
                    {const folder = $derived(row.folder || null)}
                    <FileRow
                        {arrows}
                        class="more"
                        label="Show {row.more} more"
                        depth={row.depth}
                        dropTarget={dropOn === row.folder && dropOn !== ""}
                        takes={taking === row.folder}
                        tabindex={key === stop ? 0 : -1}
                        data-path={key}
                        ondragover={(event) => over(event, folder)}
                        ondrop={(event) => drop(event, folder)}
                        onfocus={() => (focused = key)}
                        onclick={() => showAll(row.folder, key, at)}
                        onkeydown={(event) => moreKeys(event, at, row.folder)}
                    >
                        {#snippet icon()}<span class="gap"></span>{/snippet}
                    </FileRow>
                {/if}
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

    .flat {
        --lead: var(--size-24);
        flex: none;
        overflow: visible;
    }

    /* An empty list takes files too. */
    .flat.empty {
        min-height: var(--size-29);
    }

    .tree[data-drop-target] {
        border-radius: var(--radius-control);
        box-shadow: inset 0 0 0 var(--size-2) var(--color-accent);
    }

    .rows {
        position: relative;
    }

    /* Held by a finger, and ready to be dragged. */
    .rows :global(.file-row.lifted) {
        background: var(--color-lift);
        box-shadow: var(--shadow-pop);
    }

    .rows :global(.file-row.moving) {
        opacity: var(--opacity-disabled);
    }

    .slot {
        position: absolute;
        right: 0;
        left: 0;
        display: flex;
    }

    /* The room of an icon, so that the text stands below the names of the files. */
    .gap {
        flex: none;
        width: var(--glyph-size);
    }
</style>
