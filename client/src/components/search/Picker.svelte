<script lang="ts">
    import { onDestroy, onMount, tick, untrack } from "svelte";
    import { readable } from "svelte/store";
    import type { SearchGroup, SearchHit } from "../../js/bindings";
    import { PickerChoices, type PickerChoice } from "../../js/app/search/PickerChoice";
    import {
        PickerManager,
        type PickerChip,
        type PickerRow,
    } from "../../js/app/search/PickerManager";
    import { PickerPreviews } from "../../js/app/search/PickerPreviews";
    import Chip from "../look/parts/Chip.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { PhoneKeyboard } from "../phone/PhoneKeyboard";
    import { ShellContext } from "../shell/ShellContext";
    import { HitText } from "./HitText";
    import PickerHitRow from "./PickerHitRow.svelte";

    interface Props {
        repoId: string;
        // The note that asks, which links start from. It need not exist yet.
        fromPath: string;
        start: PickerChip;
        query?: string;
        // True when the words start all selected, so that typing replaces them.
        selected?: boolean;
        // True where only a link can go.
        linkOnly?: boolean;
        // True where only the files of the first chip can be taken, so no chips show.
        only?: boolean;
        onpick: (choice: PickerChoice) => void;
        onclose: () => void;
    }
    let {
        repoId,
        fromPath,
        start,
        query = "",
        selected = false,
        linkOnly = false,
        only = false,
        onpick,
        onclose,
    }: Props = $props();

    const services = ShellContext.use();
    const small = PhoneContext.find()?.small ?? readable(false);
    const { repos } = services.repos;
    const manager = untrack(() => new PickerManager(services.api, repoId, fromPath, start, query));
    const { state: view } = manager;
    const previews = untrack(() => new PickerPreviews(services.api, repoId));
    const { items } = previews;

    // How near the end of the list, in pixels, more rows are asked for.
    const NEAR = 200;
    const chips: { id: PickerChip; label: string; counted: [string, string] }[] = [
        { id: "all", label: "All", counted: ["file", "files"] },
        { id: "notes", label: "Notes", counted: ["note", "notes"] },
        { id: "artifacts", label: "Artifacts", counted: ["artifact", "artifacts"] },
    ];
    const headings: Record<SearchGroup, string> = {
        Name: "Names",
        Text: "In the text",
        Folder: "By folder",
    };

    let covered = $state(0);
    let field: HTMLDivElement;
    let results = $state<HTMLElement>();

    const list = $derived($view.list);
    const offered = $derived(PickerManager.offered($view));
    // The words of the list that shows, which can be older than those in the field.
    const asked = $derived(list?.query ?? "");
    const placeholder = $derived.by(() => {
        const chip = chips.find((entry) => entry.id === $view.chip)!;
        const total = $view.totals[chip.id];
        if (total === undefined) return `Search ${chip.counted[1]}`;
        const counted = chip.counted[total === 1 ? 0 : 1];
        return `Search ${total.toLocaleString("en-GB")} ${counted}`;
    });
    // What a tap does where all rows do the same. On All each row says it.
    const tap = $derived.by(() => {
        if (!list || list.chip === "all") return "";
        if (list.chip === "notes" || linkOnly) return "A tap adds a link";
        return "A tap shows it in the note";
    });
    const rows = $derived(
        (list?.hits ?? []).map((hit, at, hits) => ({
            hit,
            heading: asked && hits[at - 1]?.group !== hit.group ? headings[hit.group] : "",
        })),
    );
    // Where a new note goes: the folder of the note, or the notebook for one at its top.
    const place = $derived(
        fromPath.includes("/")
            ? HitText.folders(fromPath).join(" / ")
            : ($repos.find((repo) => repo.id === repoId)?.name ?? ""),
    );

    // Other words are another list, which starts at its top. More rows of the same one are not.
    const shownChip = $derived(list?.chip);
    $effect(() => {
        void [asked, shownChip];
        if (results) results.scrollTop = 0;
    });

    function scrolled(): void {
        if (!results) return;
        const { scrollHeight, scrollTop, clientHeight } = results;
        if (scrollHeight - scrollTop - clientHeight < NEAR) manager.more();
    }

    // What the row does, where the line above the list does not say it.
    function does(hit: SearchHit): string {
        const shows = !linkOnly && PickerChoices.shows(hit);
        const said = shows ? "Shows in the note" : "Adds a link";
        // A wide row has room to say it each time.
        if (!$small) return said;
        if (list?.chip === "all") return said;
        return !linkOnly && list?.chip === "artifacts" && !shows ? said : "";
    }

    function take(row: PickerRow): void {
        onpick(row.kind === "new" ? row : PickerChoices.of(row.hit, linkOnly));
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

    function keys(event: KeyboardEvent): void {
        const { key, shiftKey } = event;
        if (key !== "Escape") {
            // The other keys are those of the field, and of a keyboard that composes.
            if (!(event.target instanceof HTMLInputElement) || event.isComposing) return;
            if (key === "ArrowDown" || key === "ArrowUp")
                manager.step(key === "ArrowDown" ? 1 : -1);
            else if (key === "Tab") manager.group(shiftKey ? -1 : 1);
            else if (key === "Enter") manager.enter(take);
            else return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (key === "Escape") onclose();
        else void shown();
    }

    // A press that starts in the panel and ends beside it must not close it.
    let pressedBeside = false;

    // A press on the panel leaves the focus in the field.
    function hold(event: MouseEvent): void {
        const target = event.target as HTMLElement;
        // The list itself keeps the press, so that its scroll bar can be dragged.
        if (!(target instanceof HTMLInputElement) && target !== results) event.preventDefault();
    }

    // A press on the list or its scroll bar gives it the focus, where no key would work.
    function back(event: FocusEvent): void {
        const target = event.target;
        if (target === event.currentTarget || target === results) {
            field.querySelector("input")?.focus();
        }
    }

    onMount(() => {
        const input = field.querySelector("input");
        input?.focus();
        if (selected) input?.select();
        return PhoneKeyboard.watch(
            (inset) => (covered = inset),
            () => {},
        );
    });

    onDestroy(() => {
        manager.cleanup();
        previews.cleanup();
    });
</script>

<div
    class="picker-page"
    role="dialog"
    aria-label="Search"
    aria-modal="true"
    tabindex="-1"
    onkeydown={keys}
    onmousedown={hold}
    onfocusin={back}
    onpointerdown={(event) => (pressedBeside = event.target === event.currentTarget)}
    onclick={(event) => {
        if (pressedBeside && event.target === event.currentTarget) onclose();
    }}
>
    <div class="panel" style:padding-bottom={covered ? `${covered}px` : undefined}>
        <div class="top" bind:this={field}>
            <RoundButton aria-label="Back" onclick={onclose}>
                {#snippet icon()}<Glyph name="back" />{/snippet}
            </RoundButton>
            <InputField
                {placeholder}
                value={$view.words}
                oninput={(event) => manager.type(event.currentTarget.value)}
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
        <div class="filter">
            {#if !only}
                <div class="chips">
                    {#each chips as chip (chip.id)}
                        <!-- A press keeps the focus in the field, so that the keyboard stays. -->
                        <Chip
                            label={chip.label}
                            selected={$view.chip === chip.id}
                            onpointerdown={(event) => event.preventDefault()}
                            onclick={() => manager.choose(chip.id)}
                        />
                    {/each}
                </div>
            {/if}
            {#if list}
                <div class="line">
                    <span role="status">
                        {asked ? `${list.found.toLocaleString("en-GB")} found` : "Recent"}
                    </span>
                    <span class="tap">{tap}</span>
                </div>
            {/if}
        </div>
        <div
            class="results"
            role="listbox"
            aria-label="Results"
            bind:this={results}
            onscroll={scrolled}
        >
            {#each rows as { hit, heading }, at (hit.path)}
                {#if heading}
                    <p
                        class={["heading", { first: at === 0 && hit.group === "Name" }]}
                        role="presentation"
                    >
                        {heading}
                    </p>
                {/if}
                <PickerHitRow
                    {hit}
                    {asked}
                    action={does(hit)}
                    item={$items.get(hit.path)}
                    {previews}
                    selected={at === $view.selected}
                    onpick={() => take({ kind: "hit", hit })}
                />
            {/each}
            {#if list && asked && list.found === 0}
                <div class="nothing">
                    <p class="big">Nothing found for "{asked}"</p>
                    <p>
                        Folium looked in the names, the folders and the text. Try one word{list.chip ===
                        "artifacts"
                            ? "."
                            : ", or start a new note."}
                    </p>
                </div>
            {/if}
            {#if $view.failed}
                <p class="heading" role="alert">The search did not work.</p>
            {/if}
        </div>
        {#if offered}
            <button
                type="button"
                class="new"
                aria-label={`New note "${offered}", in ${place}`}
                aria-current={$view.selected === (list?.hits.length ?? 0) ? "true" : undefined}
                onclick={() => take({ kind: "new", name: offered })}
            >
                <span class="kind">
                    <Glyph name="plus" color="var(--color-accent)" />
                </span>
                <span class="name">New note "{offered}"</span>
                <span class="where">in {place}</span>
            </button>
        {/if}
        <p class="keys">
            <span>Up and Down to move</span>
            <span>Enter to add</span>
            <span>Tab for the next group</span>
            <span>Esc to close</span>
        </p>
    </div>
</div>

<style>
    .picker-page {
        --width-picker-panel: 760px;
        position: fixed;
        inset: 0;
        z-index: var(--layer-menu);
        display: flex;
        flex-direction: column;
        background: var(--color-surface);
    }

    .panel {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-10);
        min-height: 0;
        padding-top: var(--inset-top);
    }

    .filter {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-10);
    }

    .keys {
        display: none;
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

    .chips {
        display: flex;
        flex: none;
        gap: var(--size-6);
        padding: 0 var(--size-14);
    }

    .line {
        display: flex;
        flex: none;
        justify-content: space-between;
        gap: var(--size-10);
        padding: 0 var(--inset-phone);
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
        font-variant-numeric: lining-nums;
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

    .kind {
        display: flex;
        flex: none;
    }

    .nothing {
        padding: var(--size-24) var(--size-13);
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .big {
        color: var(--color-ink);
        font-size: var(--type-17);
        font-weight: 700;
    }

    .new {
        --glyph-size: var(--size-19);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-13);
        width: 100%;
        min-height: var(--size-56);
        padding: var(--size-8) var(--inset-phone) max(var(--size-8), var(--inset-bottom));
        background: var(--color-lift);
        text-align: left;
    }

    /* The title of a new note gets the room, and its folder is cut first. */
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
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    /* On a phone the line above the list takes the place of the first heading, and no row
       shows as chosen, because no key moves there. */
    @container folium (max-width: 559.98px) {
        /* The typed title has the whole width, and the folder stands below it. */
        .new {
            display: grid;
            grid-template-columns: auto 1fr;
            align-content: center;
            row-gap: 0;
        }

        .new .kind {
            grid-row: span 2;
        }

        .where {
            margin-left: 0;
        }

        .first {
            position: absolute;
            width: 1px;
            height: 1px;
            overflow: hidden;
            clip-path: inset(50%);
        }
    }

    /* From here on it is a panel over the dimmed page, and a row is one line. */
    @container folium (min-width: 560px) {
        .picker-page {
            z-index: var(--layer-dialog);
            align-items: center;
            padding: clamp(var(--size-12), 10%, var(--size-76)) var(--size-12) var(--size-12);
            background: var(--color-scrim-look);
        }

        .panel {
            flex: 0 1 auto;
            width: 100%;
            max-width: var(--width-picker-panel);
            max-height: 100%;
            padding: var(--size-14) 0 var(--size-10);
            overflow: hidden;
            border-radius: var(--radius-ask);
            background: var(--color-surface);
            box-shadow: var(--shadow-ask);
        }

        .top {
            padding: 0 var(--size-14);
        }

        .top > :global(button:first-child) {
            display: none;
        }

        .top > :global(.field) {
            height: var(--size-48);
            border-radius: var(--radius-result);
        }

        .filter {
            flex-direction: row;
            align-items: center;
        }

        .line {
            margin-left: auto;
            padding: 0 var(--size-26) 0 0;
        }

        .tap {
            display: none;
        }

        /* The panel is as high as its rows, up to the window. */
        .results {
            flex: 1 1 auto;
        }

        .new .kind {
            justify-content: center;
            width: var(--size-56);
        }

        .new {
            width: auto;
            min-height: var(--size-48);
            margin: 0 var(--size-13);
            padding: var(--size-8) var(--size-13);
            border-radius: var(--radius-result);
        }

        .new[aria-current="true"] {
            background: var(--color-accent-wash);
        }

        .keys {
            display: flex;
            flex: none;
            flex-wrap: wrap;
            gap: var(--size-4) var(--size-24);
            margin: 0;
            padding: 0 var(--size-26);
            color: var(--color-quiet);
            font-size: var(--type-12);
            line-height: var(--leading-18);
        }
    }
</style>
