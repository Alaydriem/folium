<script module lang="ts">
    import type { Api } from "../../js/app/services/Api";

    // The last save of each screen that went away. A renamed file goes to a new screen, which
    // reads it only when the old one has written.
    const savingOfApi = new WeakMap<Api, Map<string, Promise<void>>>();
</script>

<script lang="ts">
    import { onDestroy, onMount, untrack } from "svelte";
    import { get, readable } from "svelte/store";
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import SaveProblems from "../editor/SaveProblems.svelte";
    import NotePage from "../look/frames/NotePage.svelte";
    import MetaLine from "../look/groups/MetaLine.svelte";
    import NoteText from "../look/panels/NoteText.svelte";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import MetaItem from "../look/rows/MetaItem.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { PhoneMenus } from "../phone/PhoneMenus";
    import { ScreenContext } from "../shell/ScreenContext";
    import { ShellContext } from "../shell/ShellContext";
    import { TabLook } from "../shell/TabLook";
    import { UnreadEntry } from "../shell/UnreadEntry";
    import { CodeEditor } from "../../js/app/code/CodeEditor";
    import { CodeKeysState } from "../../js/app/code/CodeKeysState";
    import { CodeLanguage } from "../../js/app/code/CodeLanguage";
    import { NoteDetails } from "../../js/app/editor/NoteDetails";
    import { NoteLeave } from "../../js/app/editor/NoteLeave";
    import { FileActions } from "../../js/app/FileActions";
    import { Menu } from "../../js/app/overlay/Menu";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        shown?: boolean;
    }
    let { repoId, path, active, shown: onScreen = active }: Props = $props();

    const shell = ShellContext.use();
    const { api, events, overlays } = shell;
    const context = ScreenContext.use();
    const actions = new FileActions(shell);
    const leaves = NoteLeave.of(api);
    // Stands for this screen among those that show a file.
    const itself = {};
    let saving = savingOfApi.get(api);
    if (!saving) savingOfApi.set(api, (saving = new Map()));

    let parent = $state<HTMLElement>();
    let editor: CodeEditor | null = null;
    let keys = $state.raw<CodeKeysState | null>(null);
    let opened = $state(false);
    let failed = $state(false);
    // Why the file is not shown.
    let refused = $state<string | null>(null);
    let unsaved = $state(false);
    let restored = $state(false);
    let readOnly = $state<string | null>(null);
    let lines = $state(0);
    let written = $state<number | null>(null);

    // A screen lives for one file: the window makes another for another name.
    const own = untrack(() => ({ repoId, path }));
    const name = $derived(path.slice(path.lastIndexOf("/") + 1));
    const folders = $derived(TabLook.folders(path));
    const language = $derived(CodeLanguage.of(name)?.name ?? "Text");

    const { repos } = shell.repos;
    const { trees } = shell.tree;
    const repo = $derived($repos.find((one) => one.id === repoId));
    const notebook = $derived($repos.length > 1 ? repo?.name : undefined);
    const changed = $derived(
        $trees[repoId]?.entries.find((entry) => entry.path === path)?.modified_ms || written,
    );

    const phone = PhoneContext.find();
    const small = phone?.small ?? readable(false);
    const phoneState = phone?.state;
    // The pages of a phone lie over the file, whose tab stays the active one.
    const away = $derived(!onScreen || (!!$small && $phoneState?.place.view !== "screen"));

    // The sidebar opens the notebook and shows where the file is.
    function toNotebook(): void {
        void shell.opened.toggle(repoId, true);
        shell.tree.expandTo(repoId, path);
        shell.tree.brought.set({ repoId, path });
    }

    function rename(wanted: string): Promise<boolean> {
        return actions.renameFile(own.repoId, own.path, wanted);
    }

    // The empty line after the last line end is not counted.
    function count(): void {
        const doc = editor?.view.state.doc;
        if (!doc) return;
        lines = doc.lines > 1 && doc.line(doc.lines).length === 0 ? doc.lines - 1 : doc.lines;
    }

    async function copy(): Promise<void> {
        if (!editor) return;
        try {
            await navigator.clipboard.writeText(editor.view.state.doc.toString());
            overlays.toast.show("Copied");
        } catch {
            overlays.toast.show("Could not copy.");
        }
    }

    function more(event: MouseEvent): void {
        // A page has other lines than a text file, so the menu takes the kind from the list.
        const listed = get(shell.tree.trees)[repoId]?.entries.find((one) => one.path === path);
        // The code is open already.
        const menu = new PhoneMenus(shell)
            .entry(repoId, listed ?? UnreadEntry.of(path))
            .filter((one) => !Menu.isItem(one) || !["Open", "Edit code"].includes(one.label));
        overlays.contextMenu.open(event, name, menu, { detail: folders });
    }

    function open(into: HTMLElement): () => void {
        const { repoId: repo, path: file } = own;
        const key = `${repo}\n${file}`;
        let gone = false;
        let made: CodeEditor | null = null;
        let release: (() => void) | null = null;
        // Set when the file has a new name, so the file was not left.
        let moved = false;
        const holds = { edits: false, name: false, tree: false };
        const hold = (part: Partial<typeof holds>) => {
            Object.assign(holds, part);
            context.busy.set(holds.edits || holds.name || holds.tree);
        };
        const show = async (): Promise<void> => {
            await saving!.get(key);
            const document = await api.openDocument(repo, file);
            if (gone) return;
            const next = new CodeEditor({
                api,
                repoId: repo,
                parent: into,
                changed: () => {
                    count();
                    keys?.update();
                },
                saved: (ok) => (unsaved = !ok),
                waiting: (edits) => {
                    if (edits) leaves.changed(repo, next.path || file);
                    hold({ edits });
                },
                restored: () => {
                    if (gone) overlays.toast.show(`${name} is back, because you typed in it.`);
                    restored = true;
                    // In sight until the tree has the file again.
                    hold({ tree: true });
                    void shell.tree.load(repo).finally(() => hold({ tree: false }));
                },
                lost: (text) => void shell.lost.offer(repo, file, name, text),
            });
            made = editor = next;
            next.open(document);
            keys = new CodeKeysState(next.view);
            readOnly = document.read_only;
            written = document.modified_ms;
            opened = true;
            count();
            release = context.keep(
                () => next.path || file,
                () => next.flush(),
                async (renamed) => {
                    hold({ name: true });
                    if (await next.follow(renamed)) moved = true;
                    else hold({ name: false });
                },
            );
        };
        if (!$trees[repo]) void shell.tree.load(repo);
        void show().catch(async (error) => {
            if (gone) return;
            const reason = String(error);
            if (reason.includes("not text")) refused = "Folium cannot show this file.";
            else if (reason.includes("larger than 5 MB")) {
                refused = "This file is larger than 5 MB, so Folium does not open it.";
            } else failed = true;
            // The error can name a path, so only the repo is logged.
            await warn("a file did not open", { repo_id: repo });
        });
        return () => {
            gone = true;
            const last = made;
            if (!last) return;
            editor = null;
            keys = null;
            if (moved) leaves.moved(repo, file, last.path);
            // Before the editor goes, so that a last save that fails says nothing.
            else void leaves.leave(itself, repo, last.path || file, () => last.flush());
            const target = `${repo}\n${last.path || file}`;
            const done = last.destroy().then(() => {
                release?.();
                if (saving!.get(target) === done) saving!.delete(target);
            });
            saving!.set(target, done);
        };
    }

    $effect(() => {
        const into = parent;
        if (into) return untrack(() => open(into));
    });

    function save(): void {
        // A failed save shows on the page, and the next edit tries again.
        void editor?.flush().catch(() => {});
    }

    function leave(windowHidden = false): void {
        const current = editor;
        if (!current) return;
        const at = current.path || own.path;
        void leaves.leave(itself, own.repoId, at, () => current.flush(), windowHidden);
    }

    // The row of keys on a phone writes into the file in front.
    $effect(() => {
        const shown = keys;
        if (away || !active || !shown) return;
        CodeKeysState.current.set(shown);
        return () => CodeKeysState.current.update((now) => (now === shown ? null : now));
    });

    $effect(() => {
        if (!away) return leaves.shows(itself, own.repoId, own.path);
    });

    $effect(() => {
        if (away) {
            untrack(() => {
                save();
                leave();
            });
        }
    });

    $effect(() => {
        if (onScreen) untrack(() => editor?.measure());
    });

    let unlisten: (() => void) | null = null;
    let left = false;

    onMount(async () => {
        const hidden = () => {
            if (document.visibilityState !== "hidden") return;
            save();
            leave(true);
        };
        window.addEventListener("blur", save);
        document.addEventListener("visibilitychange", hidden);
        const stop = await events.onRepoChanged((change) => {
            if (change.repo_id !== own.repoId) return;
            void editor?.changedOnDisk(change.paths, change.source).catch(() => {
                void warn("a changed file was not read again", { repo_id: own.repoId });
            });
        });
        const off = () => {
            stop();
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

{#snippet end()}
    {#if opened}
        <RoundButton aria-label="Copy all" onclick={copy}>
            {#snippet icon()}<Glyph name="copy" color="currentColor" />{/snippet}
        </RoundButton>
    {/if}
    <RoundButton aria-label="More" aria-haspopup="menu" onclick={more}>
        {#snippet icon()}<Glyph name="more" color="currentColor" />{/snippet}
    </RoundButton>
{/snippet}

{#snippet noIcon()}{/snippet}

{#snippet details()}
    {#if opened}
        <div class="details">
            <div class="facts">
                <MetaLine>
                    <MetaItem label={language} icon={noIcon} />
                    <MetaItem label="{lines} {lines === 1 ? 'line' : 'lines'}" icon={noIcon} />
                    {#if changed}
                        <MetaItem label={NoteDetails.day(changed, new Date())} icon={noIcon} />
                    {/if}
                </MetaLine>
            </div>
            <PillButton class="copy" kind="quiet" label="Copy all" onclick={copy}>
                {#snippet icon()}<Glyph name="copy" />{/snippet}
            </PillButton>
        </div>
    {/if}
{/snippet}

{#snippet note()}
    <NoteText
        title={name}
        onrename={opened && !readOnly ? rename : undefined}
        ondone={() => editor?.view.focus()}
        folder={folders}
        {notebook}
        onnotebook={toNotebook}
        meta={details}
    >
        <SaveProblems what="file" {failed} {readOnly} {unsaved} {restored} />
        {#if refused}
            <p class="refused" role="alert">{refused}</p>
        {:else}
            <div class="code" bind:this={parent}></div>
        {/if}
    </NoteText>
{/snippet}

<div class="code-screen">
    {#if $small}
        <div class="bar" {@attach shell.drag?.bar}>
            <PhoneTop
                title={name}
                line={folders || (repo?.name ?? "")}
                cut="start"
                onback={() => void phone?.back()}
                {end}
            />
        </div>
    {/if}
    <NotePage withCover={false} withRelations={false} {note} />
</div>

<style>
    .code-screen {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
        /* The numbers of the code cover what scrolls under them with this color. */
        background: var(--color-surface);
    }

    .bar {
        display: flex;
        flex: none;
        padding: 0 var(--inset-phone);
    }

    .code-screen :global(.note-page) {
        flex: 1;
        min-height: 0;
        background: var(--color-surface);
    }

    .code-screen :global(h1) {
        font-family: var(--font-mono);
    }

    .details {
        display: flex;
        align-items: center;
        gap: var(--size-12);
    }

    .facts {
        flex: 1;
        min-width: 0;
    }

    /* A fact of a file has no sign before it. */
    .facts :global(.kind) {
        display: none;
    }

    /* Words with a sign, with no ground until the pointer is over them. */
    @media (hover: hover) {
        .details :global(.copy:not(:hover)) {
            background: transparent;
        }
    }

    .code {
        min-width: 0;
    }

    .refused {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-14);
    }

    /* The bar of a phone has the name, the folder and Copy. */
    @container folium (max-width: 559.98px) {
        .code-screen :global(.note-text header) {
            display: none;
        }

        /* The numbers stand near the edge of the screen. */
        .code {
            margin: 0 calc(-1 * var(--inset-phone));
        }
    }
</style>
