<script lang="ts">
    import { onDestroy, onMount, tick, untrack } from "svelte";
    import { get, readable } from "svelte/store";
    import { FileActions } from "../../js/app/FileActions";
    import type { MoveRequest } from "../../js/app/files/MoveRequest";
    import { MovedText } from "../../js/app/files/MovedText";
    import { MoveRequests } from "../../js/app/files/MoveRequests";
    import {
        FolderPickerManager,
        type FolderChoice,
    } from "../../js/app/search/FolderPickerManager";
    import { EntryLook } from "../look/parts/EntryLook";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { ShellContext } from "../shell/ShellContext";
    import FolderHitRow from "./FolderHitRow.svelte";
    import { HitText } from "./HitText";

    interface Props {
        request: MoveRequest;
    }
    let { request }: Props = $props();

    const services = ShellContext.use();
    const small = PhoneContext.find()?.small ?? readable(false);
    // The window is built for one request.
    const { repoId, entries, held, done } = untrack(() => request);
    const actions = new FileActions(services);
    const manager = new FolderPickerManager(
        services.api,
        repoId,
        entries.map((entry) => entry.path),
        () => services.folderUses.kept(repoId),
    );
    const { state: view } = manager;
    const notebook = get(services.repos.repos).find((repo) => repo.id === repoId)?.name ?? "";

    // How near the end of the list, in pixels, more rows are drawn.
    const NEAR = 200;
    const LIST = "move-folders";

    const [first] = entries;
    const moved =
        entries.length > 1
            ? MovedText.count(entries.length, held?.word)
            : first.kind === "Folder"
              ? first.name
              : EntryLook.label(first.name);
    // Empty where the entries are not in one folder.
    const parents = new Set(entries.map((entry) => HitText.folders(entry.path).join(" / ")));
    const [parent] = parents;
    const now = parents.size > 1 ? "" : parent ? `now in ${parent}` : "now at the top";

    let field: HTMLDivElement;
    let results = $state<HTMLElement>();

    const list = $derived($view.list);
    // The words of the list that shows, which can be older than those in the field.
    const asked = $derived(list?.query ?? "");
    const said = $derived(asked ? `${list!.folders.length.toLocaleString("en-GB")} found` : now);
    // The new folder stands below the list, not in it.
    const folders = $derived($view.rows.filter((row) => row.kind === "folder"));
    const drawn = $derived(folders.slice(0, $view.limit));
    const made = $derived($view.rows.find((row) => row.kind === "new"));
    const selected = $derived($view.rows[$view.selected]);
    const headings = { used: "Used last", all: "All folders", found: "" };

    const rowId = (at: number) => `${LIST}-${at}`;

    // Other words are another list, which starts at its top.
    $effect(() => {
        void asked;
        if (results) results.scrollTop = 0;
    });

    function scrolled(): void {
        if (!results) return;
        const { scrollHeight, scrollTop, clientHeight } = results;
        if (scrollHeight - scrollTop - clientHeight < NEAR) manager.more();
    }

    async function take(row: FolderChoice): Promise<void> {
        if (!MoveRequests.shared.take(request)) return;
        services.overlays.panel.close();
        let went = false;
        try {
            if (row.kind === "new") {
                went = await actions.moveToNew(repoId, entries, row.name, held);
                return;
            }
            const folder = row.folder.path || null;
            went =
                entries.length > 1 || held
                    ? await actions.moveAll(repoId, entries, folder, held)
                    : await actions.move(repoId, first.path, folder);
        } finally {
            done?.(went);
        }
    }

    async function shown(): Promise<void> {
        await tick();
        // The heading of the first row shows with it.
        if ($view.selected === 0 && results) results.scrollTop = 0;
        else
            results
                ?.querySelector('[aria-selected="true"]')
                ?.scrollIntoView?.({ block: "nearest" });
    }

    // Escape is that of the panel.
    function keys(event: KeyboardEvent): void {
        const { key } = event;
        if (event.isComposing) return;
        if (key === "ArrowDown" || key === "ArrowUp") manager.step(key === "ArrowDown" ? 1 : -1);
        else if (key === "Enter") manager.enter(take);
        else return;
        event.preventDefault();
        void shown();
    }

    // A press on a row leaves the focus in the field. The list itself keeps the press, so
    // that its scroll bar can be dragged.
    function hold(event: MouseEvent): void {
        const target = event.target as HTMLElement;
        if (!(target instanceof HTMLInputElement) && target !== results) event.preventDefault();
    }

    // The panel gives the focus to its first button, so the field takes it afterwards.
    onMount(() => void tick().then(() => field.querySelector("input")?.focus()));
    onDestroy(() => manager.cleanup());
</script>

<!-- The keys and the focus are those of the field. -->
<div class="move" role="presentation" onmousedown={hold}>
    <div class="top" bind:this={field}>
        <RoundButton aria-label="Back" onclick={() => services.overlays.panel.close()}>
            {#snippet icon()}<Glyph name="back" />{/snippet}
        </RoundButton>
        <InputField
            placeholder="Find a folder in {notebook}"
            role="combobox"
            aria-expanded="true"
            aria-controls={LIST}
            aria-autocomplete="list"
            aria-activedescendant={selected ? rowId($view.selected) : undefined}
            value={$view.words}
            oninput={(event) => manager.type(event.currentTarget.value)}
            onkeydown={keys}
        >
            {#snippet end()}
                {#if $view.words}
                    <button
                        type="button"
                        class="empty"
                        aria-label="Clear"
                        onpointerdown={(event) => event.preventDefault()}
                        onclick={() => manager.type("")}
                    >
                        <Glyph name="close" />
                    </button>
                {/if}
            {/snippet}
        </InputField>
    </div>
    <div class="line">
        <h2 class="title">Move {moved}</h2>
        <span class="said" role="status">{said}</span>
    </div>
    <div class="list" id={LIST} role="listbox" aria-label="Folders">
        <div
            class="results"
            role="presentation"
            data-testid="folders"
            bind:this={results}
            onscroll={scrolled}
        >
            {#each drawn as row, at (`${row.section}\n${row.folder.path}`)}
                {#if headings[row.section] && drawn[at - 1]?.section !== row.section}
                    <p class="heading" role="presentation">{headings[row.section]}</p>
                {/if}
                <FolderHitRow
                    id={rowId(at)}
                    folder={row.folder}
                    {asked}
                    notebook={$small ? notebook : ""}
                    selected={at === $view.selected}
                    onpick={() => void take(row)}
                />
            {/each}
        </div>
        {#if made}
            <button
                type="button"
                role="option"
                class="new"
                tabindex="-1"
                id={rowId($view.rows.length - 1)}
                aria-selected={selected === made}
                onclick={() => void take(made)}
            >
                <span class="plus"><Glyph name="plus" color="var(--color-accent)" /></span>
                <span class="name">New folder "{made.name}"</span>
                <span class="where">
                    {#if made.inside}
                        in {made.inside.split("/").join(" / ")}
                    {:else}
                        {$small ? "in" : "at the top of"}
                        {notebook}
                    {/if}
                </span>
            </button>
        {/if}
    </div>
    {#if $view.failed}
        <p class="heading" role="alert">The search did not work.</p>
    {/if}
    <p class="keys">
        <span>Up and Down to choose</span>
        <span>Enter to move</span>
        <span>Esc to close</span>
    </p>
</div>

<style>
    .move {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-10);
        height: 100%;
        min-height: 0;
        background: var(--color-surface);
    }

    .top {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-8);
        padding: var(--size-10) var(--size-14) 0 var(--size-10);
        --round-size: var(--size-touch);
    }

    .top > :global(.field) {
        flex: 1;
        min-width: 0;
    }

    .empty {
        --glyph-size: var(--size-18);
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--size-touch);
        height: var(--size-touch);
        margin-right: calc(-1 * var(--size-10));
        border-radius: var(--radius-round);
    }

    .line {
        display: flex;
        flex: none;
        align-items: baseline;
        justify-content: space-between;
        gap: var(--size-10);
        padding: 0 var(--inset-phone);
    }

    .title {
        min-width: 0;
        margin: 0;
        overflow: hidden;
        font-size: var(--type-15);
        font-weight: 700;
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .said {
        flex: 0 1 auto;
        overflow: hidden;
        color: var(--color-quiet);
        font-size: var(--type-12);
        font-variant-numeric: lining-nums;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .list {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-6);
        min-height: 0;
    }

    .results {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-height: 0;
        padding: 0 var(--size-13);
        overflow-y: auto;
    }

    .results :global(:focus-visible) {
        outline-offset: calc(-1 * var(--focus-space));
    }

    .heading {
        flex: none;
        margin: 0;
        padding: var(--size-8) var(--size-13) var(--size-2);
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .new {
        --glyph-size: var(--size-19);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-13);
        width: 100%;
        min-height: var(--size-56);
        padding: var(--size-8) var(--inset-phone);
        background: var(--color-lift);
        text-align: left;
    }

    .plus {
        display: flex;
        flex: none;
    }

    /* The typed name gets the room, and where it goes is cut first. */
    .name {
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .where {
        flex: 0 1000 auto;
        min-width: var(--size-56);
        margin-left: auto;
        overflow: hidden;
        color: var(--color-quiet);
        font-size: var(--type-12);
        text-align: right;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .keys {
        display: none;
    }

    /* From here on it is a card over the dimmed page: the title stands above the field. */
    @container folium (min-width: 560px) {
        .move {
            flex: 0 1 auto;
            height: auto;
            max-height: var(--height-move);
            padding: var(--size-14) 0;
        }

        .heading {
            padding-inline: var(--size-18);
        }

        .top {
            padding: 0 var(--size-14);
        }

        .top > :global(button:first-child) {
            display: none;
        }

        .top > :global(.field) {
            height: var(--size-52);
        }

        .line {
            order: -1;
            padding: var(--size-4) var(--size-32) var(--size-4);
        }

        /* The card is as high as its rows, up to the window. */
        .list,
        .results {
            flex: 0 1 auto;
        }

        .new {
            width: auto;
            min-height: var(--size-48);
            margin: 0 var(--size-13);
            padding: var(--size-8) var(--size-18);
            border-radius: var(--radius-result);
        }

        .new[aria-selected="true"] {
            background: var(--color-accent-wash);
        }

        .keys {
            display: flex;
            flex: none;
            flex-wrap: wrap;
            gap: var(--size-4) var(--size-24);
            margin: 0;
            padding: 0 var(--size-32);
            color: var(--color-quiet);
            font-size: var(--type-12);
            line-height: var(--leading-18);
        }
    }
</style>
