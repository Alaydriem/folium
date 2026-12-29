<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import { get, readable } from "svelte/store";
    import { QuickSearch } from "../../../js/app/search/QuickSearch";
    import type { Api } from "../../../js/app/services/Api";
    import type { ViewChoice } from "../../../js/app/ViewChoice";
    import { PhoneContext } from "../../phone/PhoneContext";
    import { RepoDye } from "../../repos/RepoDye";
    import Glyph from "../parts/Glyph.svelte";
    import RepoTile from "../parts/RepoTile.svelte";
    import BottomSheet from "./BottomSheet.svelte";

    interface Props {
        api: Api;
        // The notebooks of this view.
        choice: ViewChoice;
        // The items of each notebook in this view, by id.
        counts: Record<string, number>;
    }
    let { api, choice, counts }: Props = $props();

    // With more notebooks than this the list has a filter.
    const PLAIN = 8;

    const { shown, chosen, all, label } = untrack(() => choice);
    const total = $derived($shown.reduce((sum, repo) => sum + (counts[repo.id] ?? 0), 0));
    const ticked = $derived(new Set($chosen.map((repo) => repo.id)));

    // On a narrow screen the list is a sheet from the bottom.
    const phone = PhoneContext.find();
    const small = phone?.small ?? readable(false);

    let open = $state(false);
    // The way back closes the sheet first.
    $effect(() => {
        if (!open || !$small || !phone) return;
        return untrack(() => {
            const close = () => (open = false);
            const end = phone.front(close);
            // A sheet of a screen that the phone left would take a way back that nobody sees.
            const at = get(phone.state).place;
            const stop = phone.state.subscribe(({ place }) => place !== at && close());
            return () => {
                stop();
                end();
            };
        });
    });
    let query = $state("");
    const finder = new QuickSearch(
        untrack(() => api),
        {
            repo_ids: [],
            folder: null,
            kinds: ["Notebook"],
            fields: ["Title"],
            from_path: null,
            limit: 0,
            moving: [],
        },
    );
    const found = finder.keys;
    // Also after a change of a name, the same words ask again.
    $effect(() => {
        const ids = $shown.map((repo) => repo.id);
        untrack(() => void finder.among(ids));
    });
    onDestroy(() => finder.cleanup());
    // In the order of the list, not of the search.
    const listed = $derived($found ? $shown.filter((repo) => $found.has(repo.id)) : $shown);

    let root = $state<HTMLElement>();
    let opener = $state<HTMLButtonElement>();

    async function toggle(): Promise<void> {
        open = !open;
        query = "";
        void finder.ask(query);
        // A field with the focus would bring the keyboard over the sheet.
        if (!open || $small) return;
        await tick();
        root?.querySelector<HTMLInputElement>("input")?.focus();
    }

    function keys(event: KeyboardEvent): void {
        if (!open || event.key !== "Escape") return;
        // The screen under the list has its own use for Escape.
        event.preventDefault();
        event.stopPropagation();
        open = false;
        opener?.focus();
    }

    function outside(event: Event): void {
        if (open && !root?.contains(event.target as Node)) open = false;
    }

    // A box shows what the choice says, not what the click made of it.
    function tickBox(id: string, box: HTMLInputElement): void {
        choice.toggle(id);
        box.checked = ticked.has(id);
    }

    function tickAll(box: HTMLInputElement): void {
        choice.reset();
        box.checked = true;
    }
</script>

<svelte:window onpointerdown={outside} />

{#snippet lines()}
    {#if $shown.length > PLAIN}
        <input
            type="search"
            class="filter"
            placeholder="Filter notebooks"
            aria-label="Filter notebooks"
            bind:value={query}
            oninput={() => void finder.ask(query)}
        />
    {/if}
    <div class="rows">
        <label class="row">
            <!-- A field with the focus would bring the keyboard over a sheet. -->
            <!-- svelte-ignore a11y_autofocus -->
            <input
                type="checkbox"
                autofocus={$small}
                checked={$all}
                indeterminate={!$all}
                aria-label="All shown, {total}"
                onchange={(event) => tickAll(event.currentTarget)}
            />
            <span class="name">All shown</span>
            <span class="count">{total}</span>
        </label>
        {#each listed as repo (repo.id)}
            <label class="row">
                <input
                    type="checkbox"
                    checked={ticked.has(repo.id)}
                    aria-label="{repo.name}, {counts[repo.id] ?? 0}"
                    onchange={(event) => tickBox(repo.id, event.currentTarget)}
                />
                <RepoTile color={RepoDye.of(repo.settings)} icon={RepoDye.icon(repo.settings)} />
                <bdi class="name">{repo.name}</bdi>
                <span class="count">{counts[repo.id] ?? ""}</span>
            </label>
        {/each}
    </div>
    <p>Changes only this view.</p>
{/snippet}

{#if $shown.length > 1}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="picker"
        data-escape={open ? "" : undefined}
        bind:this={root}
        onkeydown={keys}
        onfocusout={(event) => {
            const next = event.relatedTarget as Node | null;
            if (next && !root?.contains(next)) open = false;
        }}
    >
        <button
            type="button"
            class="opener"
            aria-haspopup="dialog"
            aria-expanded={open}
            bind:this={opener}
            onclick={toggle}
        >
            <Glyph name="files" color="var(--color-soft)" />
            <bdi class="words">{$label}</bdi>
            <Glyph name="down" color="var(--color-quiet)" />
        </button>
        {#if open && $small}
            <div class="over">
                <BottomSheet title="Notebooks in this view" onclose={() => (open = false)}>
                    {@render lines()}
                </BottomSheet>
            </div>
        {:else if open}
            <div class="list" role="dialog" aria-label="Notebooks in this view" tabindex="-1">
                {@render lines()}
            </div>
        {/if}
    </div>
{/if}

<style>
    .picker {
        position: relative;
        display: flex;
        flex: none;
        min-width: 0;
        max-width: 100%;
    }

    .opener {
        --glyph-size: var(--size-14);
        display: flex;
        align-items: center;
        gap: var(--size-10);
        min-width: 0;
        max-width: 100%;
        height: var(--size-38);
        padding: 0 var(--size-14);
        border-radius: var(--radius-round);
        background: var(--color-lift);
        color: var(--color-ink);
        font-size: var(--type-13);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .words {
        max-width: var(--width-side);
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .list {
        position: absolute;
        top: calc(100% + var(--size-8));
        right: 0;
        z-index: var(--layer-menu);
        display: flex;
        flex-direction: column;
        gap: var(--size-6);
        width: var(--width-pop);
        padding: var(--size-6);
        border-radius: var(--radius-card);
        background: var(--color-lift);
        box-shadow: var(--shadow-pop);
        text-align: left;
    }

    .filter {
        flex: none;
        height: var(--size-34);
        padding: 0 var(--size-12);
        border: 0;
        border-radius: var(--radius-row);
        background: var(--color-hair);
        color: var(--color-ink);
        font: inherit;
        font-size: var(--type-13);
    }

    .rows {
        max-height: calc(8 * var(--size-38));
        overflow-y: auto;
    }

    .row {
        display: flex;
        align-items: center;
        gap: var(--size-10);
        height: var(--size-38);
        padding: 0 var(--size-12);
        border-radius: var(--radius-row);
        color: var(--color-ink);
        font-size: var(--type-13);
        font-weight: 700;
        line-height: var(--leading-20);
        cursor: pointer;
    }

    .row:focus-within {
        background: var(--color-hair);
    }

    @media (hover: hover) {
        .row:hover,
        .opener:hover {
            background: var(--color-hair);
        }
    }

    @media (pointer: coarse) {
        .row,
        .opener {
            min-height: var(--size-touch);
        }
    }

    .over {
        position: fixed;
        inset: 0;
        z-index: var(--layer-menu);
        text-align: left;
    }

    .over .rows {
        max-height: none;
    }

    .over .filter {
        height: var(--size-touch);
        font-size: var(--type-15);
    }

    .over .row {
        min-height: var(--size-touch);
        font-size: var(--type-15);
    }

    input[type="checkbox"] {
        flex: none;
        width: var(--size-18);
        height: var(--size-18);
        margin: 0;
        accent-color: var(--color-accent);
    }

    .name {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .count {
        flex: none;
        color: var(--color-quiet);
        font-weight: 400;
    }

    p {
        margin: 0;
        padding: var(--size-6) var(--size-12);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }
</style>
