<script lang="ts">
    import type { HiddenGroup } from "../../js/bindings";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { SyncText } from "./SyncText";

    interface Props {
        groups: HiddenGroup[];
        busy: boolean;
        onkeep: (folder: string) => void;
    }
    let { groups, busy, onkeep }: Props = $props();

    const SHOWN = 20;
    const files = $derived(groups.reduce((sum, group) => sum + group.files, 0));
    const size = $derived(groups.reduce((sum, group) => sum + group.size, 0));
</script>

<section class="hidden-notes">
    <h2>Hidden notes</h2>
    <p>An ignore rule hides {SyncText.files(files)} ({SyncText.size(size)}) from git.</p>
    <RowGroup>
        <ul>
            {#each groups.slice(0, SHOWN) as group (`${group.folder}\n${group.rule.file}\n${group.rule.line}`)}
                <li>
                    <Glyph name="folder" />
                    <div class="what">
                        <span>{SyncText.folderName(group.folder)}</span>
                        <span class="rule">
                            {SyncText.files(group.files)}, {SyncText.size(group.size)}.
                            {SyncText.ruleLead(group.rule)} <code>{group.rule.pattern}</code>
                        </span>
                    </div>
                    <PillButton
                        kind="quiet"
                        label="Show these to git"
                        disabled={busy}
                        onclick={() => onkeep(group.folder)}
                    />
                </li>
            {/each}
        </ul>
    </RowGroup>
    {#if groups.length > SHOWN}
        <p>And {SyncText.count(groups.length - SHOWN)} more folders.</p>
    {/if}
</section>

<style>
    .hidden-notes {
        display: flex;
        flex-direction: column;
        gap: var(--size-10);
    }

    h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-17);
        font-weight: 700;
    }

    p {
        margin: 0;
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    ul {
        margin: 0;
        padding: 0;
        list-style: none;
    }

    li {
        --glyph-size: var(--size-17);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-12);
        padding: var(--size-11) var(--size-12) var(--size-11) var(--size-16);
    }

    .what {
        display: flex;
        flex: 1 1 var(--size-200);
        flex-direction: column;
        min-width: 0;
        color: var(--color-ink);
        font-size: var(--type-14);
        line-height: var(--leading-20);
        overflow-wrap: anywhere;
    }

    .rule {
        color: var(--color-quiet);
        font-size: var(--type-12);
    }

    code {
        color: var(--color-sun);
        font-family: var(--font-mono);
    }
</style>
