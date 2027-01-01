<script module lang="ts">
    import { HeadingRequests } from "../../js/app/editor/HeadingRequests";
    import { NoteHandOvers } from "../../js/app/editor/NoteHandOvers";
    import { NoteLeave } from "../../js/app/editor/NoteLeave";
    import { RemoteImages } from "../../js/app/editor/RemoteImages";
    import type { Api } from "../../js/app/services/Api";

    // Shared by all notes of the window: a heading asked for in one note is read by another, and
    // web images load at most 4 at a time over all of them. A renamed note goes to a new screen.
    const headingRequests = new HeadingRequests();
    const handOvers = new NoteHandOvers();
    const queues = new WeakMap<Api, RemoteImages>();
</script>

<script lang="ts">
    import { onDestroy, onMount, tick, untrack, type Snippet } from "svelte";
    import { readable } from "svelte/store";
    import type { Transaction } from "@codemirror/state";
    import type { ViewUpdate } from "@codemirror/view";
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import NoteGraphDock from "../graph/NoteGraphDock.svelte";
    import FormatBar from "../editor/FormatBar.svelte";
    import LengthMarks from "../editor/LengthMarks.svelte";
    import NoteCoverChooser from "../editor/NoteCoverChooser.svelte";
    import NoteSide from "../editor/NoteSide.svelte";
    import PickerList from "../editor/PickerList.svelte";
    import SaveProblems from "../editor/SaveProblems.svelte";
    import NoteChangePage from "../editor/NoteChangePage.svelte";
    import NotePage from "../look/frames/NotePage.svelte";
    import MetaLine from "../look/groups/MetaLine.svelte";
    import NoteText from "../look/panels/NoteText.svelte";
    import Cover from "../look/parts/Cover.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import BottomSheet from "../look/panels/BottomSheet.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import PhoneHeadings from "../phone/PhoneHeadings.svelte";
    import Picker from "../search/Picker.svelte";
    import MetaItem from "../look/rows/MetaItem.svelte";
    import { ScreenContext } from "../shell/ScreenContext";
    import { ShellContext } from "../shell/ShellContext";
    import { SearchJumps } from "../search/SearchJumps";
    import { SearchSeeds } from "../search/SearchSeeds";
    import { CoverRequests } from "../../js/app/editor/CoverRequests";
    import { DroppedFiles } from "../../js/app/files/DroppedFiles";
    import { DropGuard } from "../../js/app/files/DropGuard";
    import { FormatBarState } from "../../js/app/editor/FormatBarState";
    import { FileActions } from "../../js/app/FileActions";
    import { NoteChangeManager } from "../../js/app/editor/NoteChangeManager";
    import { NoteCounts } from "../../js/app/editor/NoteCounts";
    import { NoteCover } from "../../js/app/editor/NoteCover";
    import { NoteDatesReader } from "../../js/app/editor/NoteDatesReader";
    import { NoteDetails } from "../../js/app/editor/NoteDetails";
    import { NoteHeading } from "../../js/app/editor/NoteHeading";
    import type { NoteHeadingLine } from "../../js/app/editor/NoteHeadingLine";
    import { NoteOutline } from "../../js/app/editor/NoteOutline";
    import { NotePanelChoice } from "../../js/app/editor/NotePanelChoice";
    import { NoteRelations } from "../../js/app/editor/NoteRelations";
    import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
    import { InsertChoice } from "../../js/app/editor/InsertChoice";
    import { NewNote } from "../../js/app/editor/NewNote";
    import { WriteRequests } from "../../js/app/editor/WriteRequests";
    import type { PickerChoice } from "../../js/app/search/PickerChoice";
    import type { PickerChip } from "../../js/app/search/PickerManager";
    import type { DropHint } from "../../js/app/editor/DropHint";
    import { NoteDrop } from "../../js/app/editor/NoteDrop";
    import { NoteEditor } from "../../js/app/editor/NoteEditor";
    import type { NoteHandOver } from "../../js/app/editor/NoteHandOver";
    import type { PickerState } from "../../js/app/editor/PickerState";
    import { OutsideFile } from "../../js/app/outside/OutsideFile";
    import { OutsideHost } from "../../js/app/editor/OutsideHost";
    import { ShellHost } from "../../js/app/editor/ShellHost";
    import { OutsideActions } from "../../js/app/files/OutsideActions";
    import type { Document, NoteLinks, RepoChanged } from "../../js/bindings";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        shown?: boolean;
    }
    let { repoId, path, active, shown: onScreen = active }: Props = $props();

    const shell = ShellContext.use();
    const { api, events, overlays, tabs } = shell;
    const { showMarks: marksChosen } = shell.repos;
    SearchSeeds.bind(() => shell.search());
    let remote = queues.get(api);
    if (!remote) queues.set(api, (remote = new RemoteImages(api)));
    const leaves = NoteLeave.of(api);
    // Stands for this screen among those that show a note.
    const itself = {};

    let parent = $state<HTMLElement>();
    let layer = $state<HTMLElement>();
    let body = $state<HTMLElement>();
    let scroller = $state<HTMLElement>();
    let under = $state<HTMLElement>();
    let failed = $state(false);
    let unsaved = $state(false);
    // The note was gone from the disk, and the save of its edits made it again.
    let restored = $state(false);
    let readOnly = $state<string | null>(null);
    let opened = $state(false);
    // Enter was pressed in the title, so the screen of the new name starts in the text.
    let entered = false;
    // The text starts with the title as its heading, so the title above it is left out.
    let repeated = $state(false);
    let picker = $state.raw<PickerState | null>(null);
    let pickerAt = $state({ top: 0, left: 0 });
    let list = $state<HTMLElement>();
    let editor: NoteEditor | null = null;
    // Set while something is dragged over the page that the note takes.
    let dropping = $state<DropHint | null>(null);
    // The drag is about files, and this note does not take it.
    let refusing = $state(false);
    let format = $state.raw<FormatBarState | null>(null);

    let parts = $derived(path.split("/"));
    let title = $derived(parts[parts.length - 1].replace(/\.md$/i, ""));
    let folder = $derived(parts.slice(0, -1).join("/"));

    const { repos } = shell.repos;
    const notebook = $derived(
        $repos.length > 1 ? $repos.find((repo) => repo.id === repoId)?.name : undefined,
    );

    // The sidebar opens the notebook and shows where the note is.
    function toNotebook(): void {
        void shell.opened.toggle(repoId, true);
        shell.tree.expandTo(repoId, path);
        shell.tree.brought.set({ repoId, path });
    }

    const context = ScreenContext.use();
    // The window keys the screen by its repo, so this holds as long as the screen.
    const outside = untrack(() => OutsideFile.is(repoId));
    const where = context.outside?.info ?? readable(null);
    const actions = new FileActions(shell);
    // The title can still ask for a rename when this screen is gone, and then no prop holds.
    const own = untrack(() => ({ repoId, path }));

    // What another program changed in this note since it was read.
    const changes = new NoteChangeManager(
        api,
        events,
        own.repoId,
        own.path,
        () => shell.flushes.flushRepo(own.repoId),
        (message, action) => overlays.toast.show(message, action),
        () => leaves.elsewhere(itself, own.repoId, own.path),
    );
    const { change, showing, text: changedText, failed: changeFailed, busy: changeBusy } = changes;
    void changes.start();
    onDestroy(() => changes.cleanup());

    function showChange(): void {
        picking = null;
        peeking = false;
        choosing = false;
        // A graph that lies over the note would lie over the change too.
        if (dock?.liesOver()) graphs.close(repoId, path);
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && scroller?.contains(focused)) focused.blur();
        changes.show();
    }

    let dock = $state<ReturnType<typeof NoteGraphDock>>();

    // After the page of a change is gone, the keys belong to the note again.
    let showed = false;
    $effect(() => {
        const now = $showing;
        untrack(() => {
            const ended = showed && !now;
            showed = now;
            if (!ended || !active || away) return;
            const focused = document.activeElement;
            if (focused && focused !== document.body && focused.isConnected) return;
            // On a phone or a tablet the focus of the text would bring up the keyboard.
            if (shell.platform.mobile) under?.focus({ preventScroll: true });
            else editor?.view.focus();
        });
    });

    const changeLine = $derived($change ? NoteChangeManager.line($change.at_ms, Date.now()) : "");

    async function rename(name: string, withEnter: boolean): Promise<boolean> {
        entered = withEnter;
        try {
            return await actions.renameTo(own.repoId, own.path, name);
        } finally {
            entered = false;
        }
    }

    const { trees } = shell.tree;
    const { looks } = shell.looks;
    const graphs = NoteGraphRequests.shared;
    const coverAsked = CoverRequests.shared.asked;
    // How long the text rests before the details are worked out again, so that typing stays fast.
    const REST = 600;

    // The text as last read for the details.
    let text = $state.raw("");
    let links = $state.raw<NoteLinks>({ incoming: [], outgoing: [] });
    let selected = $state.raw<string[]>([]);
    const reader = new NoteDatesReader(api);
    const { dates } = reader;
    let coverUrl = $state<string | null>(null);
    let choosing = $state(false);
    let fits = $state(true);
    let resting: ReturnType<typeof setTimeout> | null = null;

    let files = $derived($trees[repoId]?.paths ?? new Set<string>());
    let cover = $derived($looks[repoId]?.coverOf(path) ?? null);
    // A first note says where to write.
    let hint = $derived.by(() => {
        const notes = $trees[repoId]?.entries.filter((entry) => entry.kind !== "Folder");
        const alone = notes?.length === 1 && notes[0].path === path;
        return alone ? "Write your first note here." : "";
    });
    let changed = $derived(
        (($dates !== "failed" && $dates?.updated_ms) ||
            $trees[repoId]?.entries.find((entry) => entry.path === path)?.modified_ms) ??
            null,
    );
    let linked = $derived(NoteRelations.linkedNotes(links, path));
    let counts = $derived(NoteCounts.of(text));
    let outline = $derived(new NoteOutline(text, title));
    let selectedCounts = $derived(selected.length ? NoteCounts.sum(selected) : null);
    // The graph of the note takes the place of the relations.
    const openGraphs = graphs.open;
    let graphShown = $derived($openGraphs.has(NoteGraphRequests.key(repoId, path)));
    const choice = NotePanelChoice.shared;
    const { open: panelOpen } = choice;
    void choice.load().catch(() => warn("the choice of the note panel was not read"));
    // Where the panel has no room beside the note, it opens over it and starts closed.
    let peeking = $state(false);
    let peeks = $derived(peeking && !fits && !graphShown);
    context.rowEnd(panelButton);
    // A phone shows the panel in a sheet from the bottom.
    const phone = PhoneContext.find();
    const asked = phone?.relations;
    // There the format tools are in the bar above the keyboard.
    const small = phone?.small;
    const phoneState = phone?.state;
    // The pages of a phone lie over the note, which stays the active one.
    let away = $derived(!onScreen || (!!$small && $phoneState?.place.view !== "screen"));
    $effect(() => {
        // No browser tells for sure that a field was left when its screen goes out of sight.
        if (away) untrack(() => inTitle() && (document.activeElement as HTMLElement).blur());
    });
    let inSheet = $derived(!!phone && $asked === NoteGraphRequests.key(repoId, path));
    $effect(() => {
        if (inSheet && active) return phone!.over(() => phone!.closeRelations());
    });
    $effect(() => {
        if (inSheet && !active) phone!.closeRelations();
    });

    // A phone shows the clock and the head of the change in its own bar.
    $effect(() => {
        if (!phone || !active) return;
        const key = NoteGraphRequests.key(repoId, path);
        return untrack(() => phone.offerChange({ key, manager: changes, show: showChange }));
    });
    // The Back of the phone closes the change first.
    $effect(() => {
        if ($showing && active && phone) {
            return untrack(() => phone.over(() => void changes.done()));
        }
    });

    // The picker over the note. `typed` means that the choice replaces the `[[` words.
    let picking = $state.raw<{
        start: PickerChip;
        query: string;
        typed: boolean;
        linkOnly: boolean;
        // The words are the chosen ones, so typing replaces them.
        selected: boolean;
        // The link goes on a new line at the end of the note.
        atEnd: boolean;
        // Set where the choice takes the place of the selected link.
        over?: { words?: string };
    } | null>(null);

    // `typed` are the words after `[[`, also those of an open `[[` list. Without them the chosen
    // words of the note are taken.
    function openPicker(
        start: PickerChip,
        given?: string,
        atEnd = false,
        over?: { words?: string },
    ): void {
        // The picker looks in notebooks.
        if (outside) return;
        const view = editor?.view;
        // An open cell has no place for what the picker writes.
        if (!view || view.state.readOnly || cellOpen()) return;
        const typed = given ?? (atEnd ? undefined : editor!.picker?.words);
        editor!.picker?.dismiss();
        // A link that is changed stays a link.
        const linkOnly = !!over || InsertChoice.inTable(view.state, view.state.selection.main.head);
        const words = typed ?? InsertChoice.chosen(view.state);
        picking = {
            start,
            query: words,
            typed: !over && typed !== undefined,
            linkOnly,
            selected: (!!over || typed === undefined) && !!words,
            atEnd,
            over,
        };
    }

    // The focus goes back first, so that the keyboard stays up.
    function closePicker(): void {
        editor?.view.focus();
        picking = null;
    }

    function choose(choice: PickerChoice): void {
        if (!editor || !picking) return;
        const { view } = editor;
        const at = picking.over
            ? { ...InsertChoice.cursor(view.state), ...picking.over }
            : picking.atEnd
              ? InsertChoice.end(view.state)
              : picking.typed
                ? InsertChoice.typed(view.state)
                : InsertChoice.target(view.state, choice);
        closePicker();
        if (choice.kind === "hit") return InsertChoice.write(view, at, choice);
        const asked = { api, repoId, notePath: editor.path, name: choice.name };
        void NewNote.write(view, asked, at, (message) => overlays.toast.show(message));
    }

    // True once the person chose a place or wrote something. Before that the cursor stands above
    // all the text, where a link would break the fields at the top.
    let placed = false;

    function noticePlace(update: ViewUpdate): void {
        const own = (one: Transaction) =>
            ["select", "input", "delete"].some((event) => one.isUserEvent(event));
        if (update.transactions.some(own)) placed = true;
    }

    const wantedPicker = phone?.picker;
    $effect(() => {
        const wanted = $wantedPicker;
        if (!wanted || !active || wanted.key !== NoteGraphRequests.key(repoId, path)) return;
        untrack(() => {
            openPicker(wanted.start);
            phone!.takePicker();
        });
    });
    $effect(() => {
        if (picking && active && phone) return phone.over(closePicker);
    });
    $effect(() => {
        if (!active) picking = null;
    });

    // The row of the `[[` list that opens the picker.
    const everything = (query: string) => openPicker("all", query);

    const { menu: openMenu, question, panel } = overlays.store;
    $effect(() => format?.block(!!picker || !!picking || !!$openMenu || !!$question || !!$panel));
    $effect(() => {
        const shown = format;
        if (!active || !shown) return;
        FormatBarState.current.set(shown);
        return () => FormatBarState.current.update((now) => (now === shown ? null : now));
    });

    // The outline reads a text that rested, so the heading is looked for in the text of now.
    function goTo(heading: NoteHeadingLine, focus = true): void {
        if (!editor) return;
        const now = NoteDetails.headings(editor.view.state.doc.toString(), title);
        editor.goToLine(NoteOutline.lineNow(heading, outline.headings, now), focus);
    }

    // On a phone the graph lies over the note, so it closes first.
    async function goFromSheet(heading: NoteHeadingLine): Promise<void> {
        if (graphShown) {
            graphs.close(repoId, path);
            await tick();
        }
        goTo(heading, false);
    }

    function turn(): void {
        if (fits) void choice.setOpen(!$panelOpen);
        else peeking = !peeking;
    }

    function dragOver(event: DragEvent): void {
        if ($showing) return;
        const drop = NoteDrop.concerns(event) ? editor?.drop : null;
        const data = event.dataTransfer;
        if (drop?.takes(event)) {
            event.preventDefault();
            if (data) data.dropEffect = DroppedFiles.has(data) ? "copy" : "link";
            const hint = drop.hint(event);
            const top = body?.getBoundingClientRect().top ?? 0;
            const line = hint.line === null ? null : hint.line - top;
            if (dropping?.line !== line) dropping = { line };
            return;
        }
        dropping = null;
        refusing = NoteDrop.concerns(event);
        if (!refusing) return;
        // The text can be written in, so the browser would show that a drop works here.
        event.preventDefault();
        if (data) data.dropEffect = "none";
    }

    function dragEnd(): void {
        dropping = null;
        refusing = false;
        editor?.drop?.clear();
    }

    function dragLeave(event: DragEvent): void {
        const to = event.relatedTarget as Node | null;
        if (!to || !(event.currentTarget as Element).contains(to)) dragEnd();
    }

    function drop(event: DragEvent): void {
        dragEnd();
        if ($showing || !NoteDrop.concerns(event)) return;
        event.preventDefault();
        if (editor?.drop?.takes(event)) void editor.drop.drop(event);
    }

    onDestroy(DropGuard.onEnd(dragEnd));

    // An open cell has no place for a link to a note.
    const inCell = $derived(inSheet && cellOpen());

    function cellOpen(): boolean {
        return !!editor?.tables?.openCell(editor.view.state);
    }

    // Then what is added goes under all the text.
    function unplaced(): boolean {
        return !placed && editor?.view.state.selection.main.head === 0;
    }

    function linkAnother(): void {
        if (inCell) return;
        phone!.closeRelations();
        openPicker("notes", undefined, unplaced());
    }

    function addToNote(event: MouseEvent): void {
        if (!editor?.menu) return;
        const { view } = editor;
        const cell = cellOpen();
        const entries = editor.menu.addEntries(view, cell, unplaced());
        overlays.contextMenu.open(event, "Add to this note", entries, {
            below: true,
            // The focus of the note would close an open cell, so the cell takes it back itself.
            onclose: () =>
                cell ? view.contentDOM.querySelector("textarea")?.focus() : view.focus(),
        });
    }

    $effect(() => {
        if (fits || !active) peeking = false;
    });

    function rest(): void {
        if (resting) clearTimeout(resting);
        resting = setTimeout(() => (text = editor?.view.state.doc.toString() ?? text), REST);
    }

    async function readLinks(repo: string, note: string): Promise<void> {
        try {
            const found = await api.noteLinks(repo, note);
            if (repo === repoId && note === path) links = found;
        } catch {
            await warn("the links of a note were not read", { repo_id: repo });
        }
    }

    $effect(() => {
        const [repo, wanted, known] = [repoId, cover, files];
        let gone = false;
        void NoteCover.address(api, repo, wanted, known).then((url) => {
            if (!gone) coverUrl = url;
        });
        return () => (gone = true);
    });

    // Before the next effect, so that a picker that a menu asked for stays open.
    $effect(() => {
        void [repoId, path];
        choosing = false;
    });

    $effect(() => {
        if ($coverAsked !== CoverRequests.key(repoId, path)) return;
        choosing = true;
        CoverRequests.shared.done();
    });

    function save(): void {
        // A failed save shows on the note, and the next edit tries again.
        void editor?.flush().catch(() => {});
    }

    async function place(state: PickerState | null): Promise<void> {
        picker = state;
        await tick();
        if (!state || !editor || !body) return;
        const at = editor.view.coordsAtPos(state.from);
        if (!at) return;
        const base = body.getBoundingClientRect();
        pickerAt = { top: at.bottom - base.top, left: Math.max(0, at.left - base.left) };
        await tick();
        // Near the lower edge the list would open out of sight.
        list?.scrollIntoView?.({ block: "nearest" });
    }

    function open(repo: string, note: string): () => void {
        let gone = false;
        let made: NoteEditor | null = null;
        let unjump: (() => void) | null = null;
        let tools: FormatBarState | null = null;
        let release: (() => void) | null = null;
        // Set when the note has a new name, so that the screen of that name can go on from here.
        let left: { focused: boolean; scrollTop: number } | null = null;
        const holds = { edits: false, name: false, tree: false };
        const hold = (part: Partial<typeof holds>) => {
            Object.assign(holds, part);
            context.busy.set(holds.edits || holds.name || holds.tree);
        };
        const close = () => {
            gone = true;
            if (resting) clearTimeout(resting);
            unjump?.();
            if (made && left) {
                handOvers.leave(repo, made.handOver(left.focused, left.scrollTop));
                leaves.moved(repo, note, made.path);
            } else if (made) {
                // Before the editor goes, so that a last save that fails says nothing.
                const last = made;
                void leaves.leave(itself, repo, last.path || note, () => last.flush());
                // Now, while the editor is still among those that a save reaches.
                void changes.left();
            }
            tools?.destroy();
            if (format === tools) format = null;
            void made?.destroy().then(() => release?.());
            if (editor === made) editor = null;
        };
        const show = (document: Document, showMarks: boolean, kept: NoteHandOver | null) => {
            readOnly = document.read_only;
            opened = true;
            const { arrivals, tree } = shell;
            const shellHost = new ShellHost(api, repo, tabs, headingRequests, tree, arrivals);
            const host = outside
                ? new OutsideHost(shellHost, repo, tabs, arrivals, new OutsideActions(shell))
                : shellHost;
            const next = new NoteEditor({
                api,
                importer: shell.importer,
                repoId: repo,
                host,
                pages: context.pages,
                parent: parent!,
                layer: layer!,
                remote: remote!,
                showMarks,
                overlays,
                picker: (state) => void place(state),
                oneverything: everything,
                atOnce: () => !!$small,
                openPicker,
                changed: rest,
                selected: (parts) => (selected = parts),
                format: (update) => {
                    noticePlace(update);
                    tools?.update(update);
                },
                saved: (ok) => {
                    unsaved = !ok;
                    const first = made?.view.state.doc.line(1).text ?? "";
                    repeated = NoteHeading.repeats(first, title);
                    // No event tells of its own save of an outside file.
                    if (ok && outside) void readLinks(repo, note);
                },
                waiting: (edits) => {
                    // Only a notebook makes a version of a note that is left.
                    if (edits && !outside) leaves.changed(repo, next.path || note);
                    hold({ edits });
                },
                restored: () => {
                    if (gone) overlays.toast.show(`${title} is back, because you typed in it.`);
                    restored = true;
                    // In sight until the tree has the file again.
                    hold({ tree: true });
                    const found = context.outside?.read() ?? shell.tree.load(repo);
                    void found.finally(() => hold({ tree: false }));
                },
                // A notebook shows such a file in its sidebar.
                keptBeside: (other) => {
                    if (!outside) return;
                    const name = other.slice(other.lastIndexOf("/") + 1);
                    overlays.toast.show(
                        `Both changed the same words. The other text is in ${name}.`,
                    );
                },
                lost: (text) => void shell.lost.offer(repo, note, title, text),
                failed: (message) => overlays.toast.show(message),
                heading: (name) =>
                    // No rename of a file in no notebook.
                    !outside &&
                    overlays.toast.show(`Rename the file to ${name} too?`, {
                        label: "Rename",
                        run: () => void actions.renameTo(repo, next.path || note, name),
                    }),
            });
            made = next;
            next.open(document, kept?.queue);
            format = tools = new FormatBarState(next.view, next.menu!);
            repeated = NoteHeading.repeats(document.text, title);
            text = document.text;
            editor = next;
            next.setHint(hint);
            void readLinks(repo, note);
            // The dates come from the history of a notebook.
            if (!outside) void reader.read(repo, note);
            release = context.keep(
                () => next.path || note,
                () => next.flush(),
                async (renamed) => {
                    hold({ name: true });
                    if (await next.follow(renamed)) {
                        if (gone) return;
                        const { hasFocus } = next.view;
                        const focused = hasFocus || (entered && inTitle());
                        left = { focused, scrollTop: scroller?.scrollTop ?? 0 };
                    } else {
                        hold({ name: false });
                    }
                },
            );
            unjump = SearchJumps.attach(repo, note, next.view);
            if (kept) {
                next.view.dispatch({ selection: { anchor: kept.anchor, head: kept.head } });
                if (kept.focused) next.view.focus();
                if (scroller) scroller.scrollTop = kept.scrollTop;
            }
            showHeading();
            if (WriteRequests.shared.take(repo, note)) next.view.focus();
        };
        failed = false;
        repeated = false;
        unsaved = false;
        restored = false;
        picker = null;
        picking = null;
        placed = false;
        text = "";
        links = { incoming: [], outgoing: [] };
        selected = [];
        if (!outside && !$trees[repo]) void shell.tree.load(repo);
        const kept = handOvers.take(repo, note);
        if (kept) {
            show(kept.document, kept.showMarks, kept);
            return close;
        }
        void (async () => {
            try {
                const [document, settings] = await Promise.all([
                    api.openDocument(repo, note),
                    api.getAppSettings(),
                ]);
                if (!gone) show(document, $marksChosen ?? settings.show_marks, null);
            } catch {
                if (gone) return;
                failed = true;
                // The error can name a path, so only the repo is logged.
                await warn("a note did not open", { repo_id: repo });
            }
        })();
        return close;
    }

    // Not when the person went on to another place while the rename ran.
    function inTitle(): boolean {
        return !!scroller?.querySelector("h1")?.contains(document.activeElement);
    }

    function showHeading(): void {
        const heading = editor && headingRequests.take(repoId, path);
        if (heading) editor!.focusHeading(heading);
    }

    $effect(() => {
        const [repo, note] = [repoId, path];
        if (!parent || !layer) return;
        return untrack(() => open(repo, note));
    });

    function leave(windowHidden = false): void {
        const [current, note] = [editor, path];
        if (!current) return;
        const at = current.path || note;
        void leaves.leave(itself, repoId, at, () => current.flush(), windowHidden);
    }

    $effect(() => {
        if (!away) return leaves.shows(itself, repoId, path);
    });

    $effect(() => {
        if (away) {
            untrack(() => {
                save();
                leave();
                void changes.left();
            });
        }
    });

    // A note is read when its text shows, so not before it is open.
    $effect(() => {
        if (!away && opened) untrack(() => changes.arrive());
    });

    $effect(() => {
        if (onScreen) untrack(() => editor?.measure());
    });

    $effect(() => {
        if (active) untrack(showHeading);
    });

    $effect(() => {
        const words = hint;
        untrack(() => editor?.setHint(words));
    });

    $effect(() => {
        const chosen = $marksChosen;
        if (chosen !== null) untrack(() => editor?.setShowMarks(chosen));
    });

    // A file has its new name before the links have their new text.
    onDestroy(shell.tree.onRenamed((repo) => (repo === repoId ? editor?.holdLinks() : undefined)));

    let unlisten: (() => void) | null = null;
    let left = false;

    onMount(async () => {
        const escape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            if (peeks) peeking = false;
            // An open menu, question or panel takes the key for itself.
            else if (active && !event.defaultPrevented && !$openMenu && !$question && !$panel) {
                void changes.done();
            }
        };
        window.addEventListener("keydown", escape);
        const hidden = () => {
            if (document.visibilityState !== "hidden") return;
            save();
            leave(true);
        };
        window.addEventListener("blur", save);
        document.addEventListener("visibilitychange", hidden);
        const changedHere = (changed: RepoChanged) => {
            if (changed.repo_id !== repoId) return;
            if (editor) void readLinks(repoId, path);
            if (editor && !outside && changed.paths.includes(path)) {
                void reader.read(repoId, path);
            }
            void editor?.changedOnDisk(changed.paths, changed.source).catch(() => {
                void warn("a changed note was not read again", { repo_id: repoId });
            });
        };
        const stop = await (outside
            ? events.onOutsideChanged(changedHere)
            : events.onRepoChanged(changedHere));
        // A sync can commit the note, and then its dates are other ones.
        const stopSync = await events.onSyncState((changed) => {
            const ended = changed.repo_id === repoId && changed.state.kind !== "Running";
            if (ended && editor) void reader.read(repoId, path);
        });
        const off = () => {
            stop();
            stopSync();
            window.removeEventListener("keydown", escape);
            window.removeEventListener("blur", save);
            document.removeEventListener("visibilitychange", hidden);
        };
        if (left) off();
        else unlisten = off;
    });

    onDestroy(() => {
        left = true;
        unlisten?.();
    });
</script>

{#snippet coverPicture()}
    <Cover image={coverUrl ?? ""} />
{/snippet}

{#snippet details()}
    <MetaLine>
        {#if outside}
            <MetaItem label="Not in a notebook">
                {#snippet icon()}<Glyph name="folder" color="currentColor" />{/snippet}
            </MetaItem>
        {/if}
        {#if changed}
            <MetaItem label={NoteDetails.day(changed, new Date())} />
        {/if}
        <MetaItem label="{NoteCounts.minutes(counts.words)} min read">
            {#snippet icon()}<Glyph name="clock" color="currentColor" />{/snippet}
        </MetaItem>
        {#if linked && !outside}
            <MetaItem label="{linked} linked {linked === 1 ? 'note' : 'notes'}">
                {#snippet icon()}<Glyph name="graph" color="currentColor" />{/snippet}
            </MetaItem>
        {/if}
    </MetaLine>
{/snippet}

{#snippet side(onclose?: () => void, more?: Snippet)}
    <NoteSide
        {repoId}
        {path}
        {title}
        {text}
        {counts}
        selected={selectedCounts}
        dates={$dates}
        folder={outside ? ($where?.full ?? "") : undefined}
        {links}
        {onclose}
        {more}
        onexpand={() => {
            phone?.closeRelations();
            graphs.toggle(repoId, path);
        }}
        onopen={(of) => void tabs.open({ kind: "note", repoId, path: of })}
        onheading={(name) => editor?.focusHeading(name)}
        onfollow={(target, event) => {
            const newTab = event.ctrlKey || event.metaKey;
            void editor?.followLink(target.raw, newTab, event, target.name);
        }}
    />
{/snippet}

{#snippet beside()}
    {@render side(() => void choice.setOpen(false))}
{/snippet}

{#snippet panelButton()}
    {#if $change && !$showing}
        <RoundButton aria-label="What changed" title="What changed" onclick={showChange}>
            {#snippet icon()}<Glyph name="clock" color="var(--color-accent)" />{/snippet}
        </RoundButton>
    {/if}
    {#if !graphShown}
        {#if !$small && opened && !failed && !outside}
            <RoundButton
                aria-label="Add to this note"
                title="Add to this note"
                aria-haspopup="menu"
                disabled={$showing}
                onclick={addToNote}
            >
                {#snippet icon()}<Glyph name="plus" color="var(--color-quiet)" />{/snippet}
            </RoundButton>
        {/if}
        <RoundButton
            aria-label="Note details"
            title="Note details"
            aria-expanded={fits ? $panelOpen : peeks}
            disabled={$showing}
            onclick={turn}
        >
            {#snippet icon()}<Glyph name="info" color="var(--color-quiet)" />{/snippet}
        </RoundButton>
    {/if}
{/snippet}

{#snippet anotherLink()}
    <div class="more-link">
        <PillButton
            kind="quiet"
            on="lift"
            label="Link to another note"
            aria-disabled={inCell || undefined}
            onclick={linkAnother}
        />
    </div>
{/snippet}

{#snippet note()}
    <NoteText
        title={repeated ? "" : title}
        onrename={opened && !readOnly && !outside ? rename : undefined}
        ondone={() => editor?.view.focus()}
        folder={($where ? $where.shown.split("/") : parts.slice(0, -1)).join(" / ")}
        {notebook}
        onnotebook={$small ? undefined : toNotebook}
        overCover={!!coverUrl}
        meta={details}
    >
        <SaveProblems what="note" {failed} {readOnly} {unsaved} {restored} />
        <div class="body" bind:this={body}>
            <div bind:this={parent}></div>
            <div class="pages" bind:this={layer}></div>
            {#if dropping && dropping.line !== null}
                <div class="drop-line" style:top="{dropping.line}px"></div>
            {/if}
            {#if format && body && !$small}
                <FormatBar {format} {body} {scroller} mac={shell.platform.mac} />
            {/if}
            {#if picker}
                <div
                    class="picker"
                    bind:this={list}
                    style:top="{pickerAt.top}px"
                    style:left="min({pickerAt.left}px, 100% - var(--width-picker))"
                >
                    <PickerList
                        state={picker}
                        {folder}
                        everything
                        onpick={(index) => editor?.picker?.accept(index)}
                    />
                </div>
            {/if}
        </div>
    </NoteText>
    <!-- A click under the text goes to its end. The keys for that are in the editor. -->
    <div
        class="rest"
        role="presentation"
        onmousedown={(event) => {
            if (!editor) return;
            event.preventDefault();
            editor.view.dispatch({ selection: { anchor: editor.view.state.doc.length } });
            editor.view.focus();
        }}
    ></div>
{/snippet}

<NoteGraphDock bind:this={dock} {repoId} {path} {active} shown={onScreen}>
    <div
        class={[
            "page",
            {
                refusing,
                "with-line": dropping && dropping.line !== null,
                "with-graph": graphShown,
            },
        ]}
        role="presentation"
        data-drop-target={dropping ? "" : undefined}
        ondragover={dragOver}
        ondragleave={dragLeave}
        ondrop={drop}
    >
        <!-- The editor stays, so that it keeps its text and its place. -->
        <div
            bind:this={under}
            tabindex="-1"
            class={["under", { covered: $showing }]}
            inert={$showing}
            aria-hidden={$showing}
        >
            <NotePage
                withCover={!!coverUrl}
                cover={coverPicture}
                {note}
                relations={onScreen && !graphShown && $panelOpen ? beside : undefined}
                onfit={(now) => (fits = now)}
                bind:scroller
            />
        </div>
        {#if $showing}
            <NoteChangePage
                {api}
                {repoId}
                {path}
                {notebook}
                small={!!$small}
                line={changeLine}
                text={$changedText}
                failed={$changeFailed}
                busy={$changeBusy}
                onbringback={() => void changes.bringBack()}
                ondone={() => void changes.done()}
                onretry={() => changes.retry()}
            />
        {/if}
        {#if scroller && opened && !$showing}
            <LengthMarks
                {outline}
                {scroller}
                {active}
                lines={(top, bottom) => editor?.linesAt(top, bottom) ?? null}
                onheading={(heading) => goTo(heading)}
            />
        {/if}
        {#if phone && $small && !away && scroller && opened}
            <PhoneHeadings
                noteKey={NoteGraphRequests.key(repoId, path)}
                {title}
                {outline}
                {scroller}
                lines={(top, bottom) => editor?.linesAt(top, bottom) ?? null}
                onheading={(heading) => void goFromSheet(heading)}
            />
        {/if}
        {#if peeks && active}
            <!-- A press beside the panel closes it. -->
            <div class="beside" role="presentation" onclick={() => (peeking = false)}></div>
            <div class="peek">{@render side(() => (peeking = false))}</div>
        {/if}
        {#if inSheet && active}
            <div class="sheet">
                <BottomSheet title="Note details" onclose={() => phone!.closeRelations()}>
                    {@render side(undefined, anotherLink)}
                </BottomSheet>
            </div>
        {/if}
        {#if picking && active}
            <Picker
                {repoId}
                fromPath={path}
                start={picking.start}
                query={picking.query}
                selected={picking.selected}
                linkOnly={picking.linkOnly}
                onpick={choose}
                onclose={closePicker}
            />
        {/if}
        <!-- It would lie over "Done" of a change and take the press. -->
        {#if !failed && !outside && !$showing}
            <NoteCoverChooser
                {repoId}
                {path}
                cover={coverUrl ? cover : null}
                open={choosing}
                onopen={(open) => (choosing = open)}
            />
        {/if}
    </div>
</NoteGraphDock>

<style>
    .page {
        position: relative;
        width: 100%;
        height: 100%;
        min-height: 0;
    }

    .under {
        display: flex;
        width: 100%;
        height: 100%;
        min-height: 0;
    }

    /* It takes the focus only to hold it for the note. */
    .under:focus {
        outline: none;
    }

    .covered {
        visibility: hidden;
    }

    /* The frame lies over the page, so that a cover does not hide it. */
    :global(html[data-dragging]) .page[data-drop-target]::after {
        content: "";
        position: absolute;
        inset: 0;
        z-index: var(--layer-menu);
        border-radius: var(--radius-control);
        box-shadow: inset 0 0 0 var(--size-2) var(--color-accent);
        pointer-events: none;
    }

    /* Here the graph lies over the note. */
    @container folium (max-width: 899.98px) {
        .with-graph :global(.length-marks) {
            display: none;
        }
    }

    .refusing :global(.cm-dropCursor),
    .with-line :global(.cm-dropCursor) {
        display: none;
    }

    .drop-line {
        position: absolute;
        right: 0;
        left: 0;
        height: var(--size-2);
        border-radius: var(--radius-round);
        background: var(--color-accent);
        pointer-events: none;
    }

    .beside {
        position: absolute;
        inset: 0;
        z-index: var(--layer-menu);
    }

    .peek {
        position: absolute;
        top: var(--size-8);
        right: var(--size-8);
        z-index: var(--layer-menu);
        max-width: calc(100% - var(--size-16));
        max-height: calc(100% - var(--size-16));
        padding: var(--size-16);
        overflow: auto;
        border-radius: var(--radius-card);
        background: var(--color-surface);
        box-shadow: var(--shadow-pop);
    }

    .sheet {
        position: fixed;
        inset: 0;
        z-index: var(--layer-menu);
    }

    /* In the sheet the panel takes the whole width. */
    .sheet {
        --width-relations: 100%;
        --graph-ground: var(--color-lift);
    }

    .sheet :global(.note-panel) {
        padding: 0 var(--size-10);
    }

    .sheet :global(.relations > .head) {
        --round-size: var(--size-touch);
    }

    .more-link :global([aria-disabled="true"]) {
        opacity: var(--opacity-disabled);
        cursor: default;
    }

    .more-link {
        display: flex;
        flex: none;
        justify-content: center;
        padding-top: var(--size-12);
    }

    .body {
        position: relative;
    }

    .pages {
        position: absolute;
        top: 0;
        left: 0;
    }

    .pages :global(.cm-page) {
        position: absolute;
        padding: var(--size-4) 0;
    }

    .picker {
        position: absolute;
        max-width: 100%;
        z-index: var(--layer-menu);
    }

    .rest {
        flex: 1;
        min-height: var(--size-56);
        cursor: text;
    }
</style>
