<script lang="ts">
    import type { Conflict, ConflictAnswer } from "../../js/bindings";
    import ConflictPair from "../look/panels/ConflictPair.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { TabLook } from "../shell/TabLook";
    import { ConflictExcerpt } from "./ConflictExcerpt";
    import type { ExcerptPart } from "./ExcerptPart";
    import { SyncTime } from "./SyncTime";

    interface Props {
        conflict: Conflict;
        busy: boolean;
        onanswer: (answer: ConflictAnswer) => void;
    }
    let { conflict, busy, onanswer }: Props = $props();

    const excerpt = $derived(ConflictExcerpt.of(conflict.mine.text, conflict.other.text));
</script>

{#snippet lines(shown: ExcerptPart[][])}
    {#each shown as line, at (at)}
        <p>
            <span class="line">
                {#each line as part, index (index)}
                    {#if part.found}<mark>{part.text}</mark>{:else}{part.text}{/if}
                {/each}
            </span>
        </p>
    {:else}
        <p class="none">Without these lines.</p>
    {/each}
    {#if excerpt.more}<p class="none">And more lines.</p>{/if}
{/snippet}

{#snippet mine()}{@render lines(excerpt.mine)}{/snippet}
{#snippet other()}{@render lines(excerpt.other)}{/snippet}

<section class="conflict">
    <div class="head">
        <div class="words">
            <h2>{TabLook.name(conflict.path)} changed in two places</h2>
            <span>The version you don't pick stays in the note's history.</span>
        </div>
        <PillButton label="Keep both lines" disabled={busy} onclick={() => onanswer("Both")} />
    </div>
    <ConflictPair
        leftTitle="This computer"
        leftMeta={SyncTime.at(conflict.mine.at_ms, Date.now())}
        rightTitle={conflict.other.device || "Other device"}
        rightMeta={SyncTime.at(conflict.other.at_ms, Date.now())}
        {busy}
        leftLines={mine}
        rightLines={other}
        onleft={() => onanswer("Mine")}
        onright={() => onanswer("Other")}
    />
</section>

<style>
    .conflict {
        display: flex;
        flex-direction: column;
        gap: var(--size-14);
    }

    .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--size-12);
    }

    .words {
        display: flex;
        flex: 1 1 var(--size-300);
        flex-direction: column;
        gap: var(--size-4);
        min-width: 0;
    }

    h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-21);
        font-weight: 700;
        line-height: var(--size-32);
        overflow-wrap: anywhere;
    }

    .words span {
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    p {
        margin: 0;
    }

    mark {
        background: transparent;
        color: var(--color-accent);
        font-weight: 700;
    }

    .none {
        color: var(--color-quiet);
    }
</style>
