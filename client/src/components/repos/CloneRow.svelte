<script lang="ts">
    import type { CloneJob } from "../../js/app/CloneJob";
    import { CloneText } from "./CloneText";
    import { RepoDye } from "./RepoDye";

    interface Props {
        job: CloneJob;
        selected?: boolean;
        onchoose: () => void;
    }
    let { job, selected = false, onchoose }: Props = $props();

    const total = $derived(job.progress?.total ?? 0);
    const share = $derived(total ? (100 * (job.progress?.done ?? 0)) / total : 0);
</script>

<li>
    <button type="button" class={{ selected }} aria-current={selected} onclick={onchoose}>
        <span class="mark" aria-hidden="true" style:background={RepoDye.of({ color: "Purple" })}
        ></span>
        <span class="words">
            <span class="name">{CloneText.name(job)}</span>
            <span class={["detail", { failed: job.failure }]}>{CloneText.row(job)}</span>
            {#if !job.failure}
                <span class="bar" aria-hidden="true"><span style:width="{share}%"></span></span>
            {/if}
        </span>
    </button>
</li>

<style>
    button {
        display: flex;
        align-items: flex-start;
        gap: var(--size-13);
        width: 100%;
        padding: var(--size-14) var(--size-16);
        border-radius: var(--radius-card);
    }

    .selected {
        background: var(--color-lift);
    }

    .mark {
        flex: none;
        width: var(--size-22);
        height: var(--size-22);
        border-radius: var(--size-20) var(--size-20) var(--size-20) var(--size-4);
        opacity: 0.55;
    }

    .words {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-4);
        min-width: 0;
    }

    .name {
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-15);
        font-weight: 700;
        line-height: var(--leading-22);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .detail {
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--size-19);
    }

    .failed {
        color: var(--color-clay);
    }

    .bar {
        display: block;
        overflow: hidden;
        height: var(--size-5);
        border-radius: var(--radius-round);
        background: var(--color-hair);
    }

    .bar span {
        display: block;
        height: 100%;
        background: var(--color-accent);
    }

    @media (hover: hover) {
        button:not(.selected):hover {
            background: var(--color-lift);
        }
    }
</style>
