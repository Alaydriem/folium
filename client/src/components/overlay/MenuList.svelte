<script lang="ts">
    import { MENU_DIVIDER, Menu, type MenuEntry, type MenuItem } from "../../js/app/overlay/Menu";
    import { KeyShortcut } from "./KeyShortcut";
    import Glyph from "../look/parts/Glyph.svelte";
    import Row from "../look/rows/MenuItem.svelte";
    import { MenuGlyph } from "./MenuGlyph";

    interface Props {
        entries: MenuEntry[];
        // The submenu item of this list that is open.
        open?: MenuItem;
        choose: (item: MenuItem) => void;
    }
    let { entries, open, choose }: Props = $props();

    // A section holds the items up to the next divider or section.
    const runs = $derived.by(() => {
        const runs: { section?: string; entries: MenuEntry[] }[] = [{ entries: [] }];
        for (const entry of entries) {
            const last = runs[runs.length - 1];
            if (entry === MENU_DIVIDER) {
                runs.push({ entries: [entry] });
            } else if (Menu.isItem(entry)) {
                last.entries.push(entry);
            } else {
                runs.push({ section: entry.section, entries: [] });
            }
        }
        return runs;
    });

    // An item of a tree keeps its icon, and its tick has a place of its own.
    function inTree(item: MenuItem): boolean {
        return item.depth !== undefined || item.count !== undefined;
    }

    // A row of a line with a key goes where its line goes.
    function keyOf(entry: MenuEntry): string | undefined {
        return Menu.isItem(entry) ? entry.key : undefined;
    }
</script>

{#snippet row(entry: MenuEntry)}
    {#if entry === MENU_DIVIDER}
        <div class="divider" role="separator"></div>
    {:else if Menu.isItem(entry)}
        {#snippet icon()}
            <Glyph
                name={entry.on && !inTree(entry)
                    ? "check"
                    : (entry.glyph ?? MenuGlyph.of(entry.icon))}
                color="currentColor"
            />
        {/snippet}
        <Row
            data-key={entry.key}
            label={entry.label}
            aria-label={entry.spoken ?? entry.label}
            keys={entry.hint ?? ""}
            state={entry.danger ? "danger" : entry === open ? "selected" : "plain"}
            more={entry.submenu !== undefined}
            depth={entry.depth}
            count={entry.count}
            current={inTree(entry) && entry.on}
            {icon}
            role={entry.on === undefined ? "menuitem" : "menuitemcheckbox"}
            aria-keyshortcuts={entry.hint ? KeyShortcut.aria(entry.hint) : undefined}
            aria-checked={entry.on}
            aria-disabled={entry.disabled || undefined}
            aria-haspopup={entry.submenu ? "menu" : undefined}
            aria-expanded={entry.submenu ? entry === open : undefined}
            onclick={entry.disabled ? undefined : () => choose(entry)}
        />
    {/if}
{/snippet}

{#each runs as run, i (i)}
    {#if run.section === undefined}
        {#each run.entries as entry, j (keyOf(entry) ?? j)}
            {@render row(entry)}
        {/each}
    {:else}
        <div role="group" aria-label={run.section}>
            <div class="section" aria-hidden="true">{run.section}</div>
            {#each run.entries as entry, j (keyOf(entry) ?? j)}
                {@render row(entry)}
            {/each}
        </div>
    {/if}
{/each}

<style>
    .divider {
        flex: none;
        height: var(--size-6);
    }

    .section {
        padding: var(--size-6) var(--size-11) var(--size-4);
        color: var(--color-soft);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }
</style>
