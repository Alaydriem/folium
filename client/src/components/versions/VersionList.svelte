<script lang="ts">
    import type { VersionRow } from "../../js/app/VersionRow";
    import Dot from "../look/parts/Dot.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { VersionWords } from "./VersionWords";

    interface Props {
        rows: VersionRow[];
        chosen: string | null;
        ownDevice: string;
        mobile: boolean;
        // The time that days are counted from.
        now: number;
        more: boolean;
        cut: boolean;
        onchoose: (key: string) => void;
        onmore: () => void;
    }
    let { rows, chosen, ownDevice, mobile, now, more, cut, onchoose, onmore }: Props = $props();
</script>

<ul aria-label="Versions">
    {#each rows as row (row.key)}
        <li>
            <button
                type="button"
                aria-current={row.key === chosen ? "true" : undefined}
                onclick={() => onchoose(row.key)}
            >
                <Dot color={row.key === chosen ? "var(--color-accent)" : "var(--color-hair)"} />
                <span class="words">
                    <span class="when">{VersionWords.when(row.atMs, now)}</span>
                    <span class="detail">
                        {VersionWords.detail(row, ownDevice, mobile, row.now)}
                    </span>
                </span>
            </button>
        </li>
    {/each}
</ul>
{#if more}
    <div class="end"><PillButton kind="quiet" label="Show more" onclick={onmore} /></div>
{/if}
{#if cut}<p class="end">Older versions are not on this device.</p>{/if}

<style>
    ul {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-4);
        margin: 0;
        padding: 0;
        list-style: none;
    }

    button {
        display: flex;
        align-items: baseline;
        gap: var(--size-14);
        width: 100%;
        min-height: var(--size-touch);
        padding: var(--size-10) var(--size-10);
        border-radius: var(--radius-row-large);
    }

    @media (hover: hover) {
        button:hover {
            background: var(--color-lift);
        }
    }

    button[aria-current="true"] {
        background: var(--color-accent-wash);
    }

    .words {
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .when {
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    [aria-current="true"] .when {
        color: var(--color-accent);
    }

    .detail {
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
        overflow-wrap: anywhere;
    }

    .end {
        margin: 0;
        padding: var(--size-8) var(--size-10);
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    div.end {
        display: flex;
    }
</style>
