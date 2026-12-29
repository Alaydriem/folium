<script lang="ts">
    import type { DeletionAnswer, DeletionQuestion } from "../../js/bindings";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import ProgressBar from "../look/parts/ProgressBar.svelte";
    import { SyncText } from "./SyncText";

    interface Props {
        question: DeletionQuestion;
        busy: boolean;
        // Settles when the sync that the answer starts has ended.
        onanswer: (answer: DeletionAnswer) => Promise<void>;
    }
    let { question, busy, onanswer }: Props = $props();

    const SHOWN = 8;
    const rows = $derived(SyncText.folders(question));

    // What the answer of this card does, for as long as it runs.
    let work = $state("");

    async function choose(answer: DeletionAnswer): Promise<void> {
        work = SyncText.deletionWork(question, answer);
        try {
            await onanswer(answer);
        } finally {
            work = "";
        }
    }
</script>

<section class="deletion">
    <div class="title">
        <Glyph name="alert" color="var(--color-sun)" />
        <h1>{SyncText.deletionTitle(question)}</h1>
    </div>
    <p class="body">{SyncText.deletionBody(question)}</p>
    <ul>
        {#each rows.slice(0, SHOWN) as row (row.name)}
            <li>
                <Glyph name="folder" />
                <span class="folder">{row.name}</span>
                <span class="count">{row.count}</span>
            </li>
        {/each}
    </ul>
    {#if rows.length > SHOWN}
        <p class="note">And {SyncText.count(rows.length - SHOWN)} more folders.</p>
    {/if}
    {#if question.rule}
        <p class="note">
            {SyncText.ruleLead(question.rule)} <code>{question.rule.pattern}</code>
        </p>
    {/if}
    <div>
        <p class="work" role="status">{work}</p>
        {#if work}
            <ProgressBar label={work} />
        {:else}
            <div class="answers">
                <PillButton
                    kind="quiet"
                    label="Decide later"
                    disabled={busy}
                    onclick={() => choose("Later")}
                />
                <PillButton
                    kind="danger"
                    label={question.incoming
                        ? "Remove them here too"
                        : "Remove them from the notebook"}
                    disabled={busy}
                    onclick={() => choose("Remove")}
                />
                <PillButton
                    label="Keep the files in this notebook"
                    disabled={busy}
                    onclick={() => choose("Keep")}
                />
            </div>
        {/if}
    </div>
</section>

<style>
    .deletion {
        display: flex;
        flex-direction: column;
        gap: var(--size-14);
        padding: var(--size-26);
        border-radius: var(--radius-ask);
        background: var(--color-surface);
        box-shadow: var(--shadow-ask);
    }

    .title {
        --glyph-size: var(--size-22);
        display: flex;
        align-items: center;
        gap: var(--size-12);
    }

    h1 {
        margin: 0;
        min-width: 0;
        color: var(--color-ink);
        font-size: var(--type-19);
        font-weight: 700;
        line-height: var(--size-26);
    }

    p {
        margin: 0;
    }

    .body {
        color: var(--color-soft);
        font-size: var(--type-14);
        line-height: var(--leading-22);
    }

    ul {
        margin: 0;
        padding: var(--size-4) 0;
        border-radius: var(--radius-card);
        background: var(--color-base);
        list-style: none;
    }

    li {
        --glyph-size: var(--size-16);
        display: flex;
        align-items: center;
        gap: var(--size-10);
        padding: var(--size-5) var(--size-12);
        color: var(--color-ink);
        font-size: var(--type-14);
        line-height: var(--leading-20);
    }

    .folder {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
    }

    .count {
        color: var(--color-quiet);
        font-size: var(--type-12);
        font-variant-numeric: lining-nums tabular-nums;
    }

    .note {
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    code {
        margin-left: var(--size-6);
        color: var(--color-sun);
        font-family: var(--font-mono);
    }

    .work:not(:empty) {
        margin-bottom: var(--size-10);
        color: var(--color-ink);
        font-size: var(--type-14);
        line-height: var(--leading-22);
    }

    .answers {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--size-10);
    }
</style>
