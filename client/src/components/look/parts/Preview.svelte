<script lang="ts">
    import type { PreviewKind } from "./PreviewKind";

    interface Props {
        // What the made-up artifact shows.
        kind?: PreviewKind;
    }
    let { kind = "chart" }: Props = $props();

    const bars = [62, 48, 70, 95, 120, 58, 40, 52, 110, 142, 128, 90];
    const beds = [
        [44, 24, 74, 142],
        [130, 24, 146, 62],
        [130, 98, 68, 68],
        [208, 98, 68, 68],
    ];
    const phases = [
        [0, -11],
        [1, -20],
        [3, 20],
        [4, 11],
    ];
    const lines = [150, 110, 170, 90, 130];
    const marks = ["bed-3", "bed-1", "sun", "bed-4", "clay"];
</script>

<div class="preview {kind}" aria-hidden="true">
    <svg
        viewBox={kind === "chart" ? "0 0 640 190" : "0 0 320 190"}
        preserveAspectRatio={kind === "chart" ? "none" : "xMidYMid meet"}
    >
        {#if kind === "chart"}
            {#each bars as height, i (i)}
                <rect
                    class={i % 3 === 1 ? "accent" : "water"}
                    x={14 + i * 52}
                    y={176 - height}
                    width="34"
                    {height}
                    rx="7"
                    opacity={0.55 + height / 320}
                />
            {/each}
        {:else if kind === "beds"}
            {#each beds as [x, y, width, height], i (i)}
                <rect class="bed-{i + 1}" {x} {y} {width} {height} rx="10" />
            {/each}
        {:else if kind === "clock"}
            <circle class="face" cx="160" cy="95" r="70" />
            <path class="hands" d="M160 32v9M160 149v9M97 95h9M214 95h9M160 95V52M160 95l32 19" />
        {:else if kind === "moon"}
            {#each { length: 5 }, i (i)}
                <circle class="moonlight" cx={68 + i * 46} cy="95" r="17" />
            {/each}
            {#each phases as [i, offset] (i)}
                <circle class="shade" cx={68 + i * 46 + offset} cy="95" r="17" />
            {/each}
        {:else}
            {#each lines as width, i (i)}
                <rect class="line" x="54" y={29 + i * 29} {width} height="11" rx="5.5" />
            {/each}
            {#each marks as mark, i (i)}
                <circle class={mark} cx="260" cy={34.5 + i * 29} r="7" />
            {/each}
        {/if}
    </svg>
</div>

<style>
    .preview {
        flex: none;
        width: 100%;
        height: var(--preview-height, var(--size-200));
        overflow: hidden;
        border-radius: var(--preview-radius, var(--radius-card));
    }

    svg {
        width: 100%;
        height: 100%;
    }

    .chart {
        background: var(--preview-chart);
    }

    .beds {
        background: var(--preview-beds);
    }

    .clock {
        background: var(--preview-clock);
    }

    .moon {
        background: var(--preview-moon);
    }

    .list {
        background: var(--preview-list);
    }

    .accent {
        fill: var(--color-accent);
    }

    .water {
        fill: var(--color-water);
    }

    .bed-1 {
        fill: var(--preview-bed-1);
    }

    .bed-2 {
        fill: var(--preview-bed-2);
    }

    .bed-3 {
        fill: var(--preview-bed-3);
    }

    .bed-4 {
        fill: var(--preview-bed-4);
    }

    .sun {
        fill: var(--color-sun);
    }

    .clay {
        fill: var(--color-clay);
    }

    .face {
        fill: var(--preview-face);
    }

    .hands {
        fill: none;
        stroke: var(--preview-clock);
        stroke-width: 4.5;
        stroke-linecap: round;
    }

    .moonlight {
        fill: var(--preview-moonlight);
    }

    .shade {
        fill: var(--preview-moon);
    }

    .line {
        fill: var(--preview-line);
    }
</style>
