<script lang="ts">
    import type { CloneJob } from "../../js/app/CloneJob";
    import Glyph from "../look/parts/Glyph.svelte";
    import ProgressBar from "../look/parts/ProgressBar.svelte";
    import RepoTile from "../look/parts/RepoTile.svelte";
    import { CloneText } from "./CloneText";
    import { RepoDye } from "./RepoDye";

    interface Props {
        job: CloneJob;
    }
    let { job }: Props = $props();

    const at = $derived(CloneText.at(job));
    const total = $derived(job.progress?.total ?? 0);
    const done = $derived(job.progress?.done ?? 0);
    const numbers = $derived(CloneText.numbers(job));
    const color = $derived(RepoDye.of({ color: job.color ?? "Purple", dye: job.dye }));
</script>

<div class="status">
    <div class="head">
        <RepoTile {color} icon={RepoDye.shownIcon(job)} />
        <div class="words">
            <p class="name">{CloneText.name(job)}</p>
            <p class="address">{CloneText.address(job.url)}</p>
        </div>
    </div>
    <ol>
        {#each CloneText.STEPS as step, index (step.phase)}
            <li
                class={{ done: index < at, now: index === at }}
                aria-current={index === at ? "step" : undefined}
            >
                <span class="sign" aria-hidden="true">
                    {#if index < at}
                        <Glyph name="check" color="var(--color-leaf)" />
                    {:else}
                        <span class="dot"></span>
                    {/if}
                </span>
                <div class="text">
                    <span class="word">
                        {index < at ? step.done : index === at ? step.now : step.later}
                    </span>
                    {#if index === at}
                        <ProgressBar
                            label="Cloning {CloneText.name(job)}"
                            {done}
                            {total}
                            text={CloneText.row(job)}
                        />
                        {#if numbers}<span class="numbers">{numbers}</span>{/if}
                    {/if}
                </div>
            </li>
        {/each}
    </ol>
</div>

<style>
    .status {
        display: flex;
        flex-direction: column;
        gap: var(--size-18);
        min-width: 0;
    }

    .head {
        display: flex;
        align-items: center;
        gap: var(--size-14);
        min-width: 0;
        --tile-size: var(--size-44);
        --tile-mark: var(--size-24);
    }

    .words,
    .text {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
    }

    p {
        margin: 0;
        overflow-wrap: anywhere;
    }

    .name {
        color: var(--color-ink);
        font-size: var(--type-21);
        font-weight: 700;
    }

    .address {
        color: var(--color-quiet);
        font-size: var(--type-13);
    }

    ol {
        display: flex;
        flex-direction: column;
        gap: var(--size-14);
        margin: 0;
        padding: 0;
        list-style: none;
    }

    li {
        display: flex;
        gap: var(--size-13);
        color: var(--color-quiet);
    }

    .done {
        color: var(--color-soft);
    }

    .now {
        color: var(--color-ink);
        font-weight: 700;
    }

    .sign {
        --glyph-size: var(--size-18);
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--size-18);
        height: var(--leading-22);
    }

    .dot {
        width: var(--size-5);
        height: var(--size-5);
        border-radius: var(--radius-round);
        background: var(--color-quiet);
    }

    .now .dot {
        width: var(--size-10);
        height: var(--size-10);
        background: var(--color-accent);
    }

    .text {
        gap: var(--size-8);
        line-height: var(--leading-22);
    }

    .numbers {
        color: var(--color-soft);
        font-size: var(--type-13);
        font-weight: 400;
    }
</style>
