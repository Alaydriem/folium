<script lang="ts">
    interface Props {
        label: string;
        done?: number;
        // With no total the bar moves, because how much is left is not known.
        total?: number;
        text?: string;
    }
    let { label, done = 0, total = 0, text }: Props = $props();
</script>

<div
    class={["bar", { waiting: !total }]}
    role="progressbar"
    aria-label={label}
    aria-valuemin="0"
    aria-valuemax={total || undefined}
    aria-valuenow={total ? done : undefined}
    aria-valuetext={text}
>
    <span style:width={total ? `${(100 * done) / total}%` : undefined}></span>
</div>

<style>
    .bar {
        overflow: hidden;
        height: var(--size-8);
        border-radius: var(--radius-round);
        background: var(--color-hair);
    }

    .bar span {
        display: block;
        height: 100%;
        border-radius: var(--radius-round);
        background: var(--color-accent);
    }

    .waiting span {
        width: 30%;
        animation: sweep 1.4s ease-in-out infinite alternate;
    }

    @keyframes sweep {
        to {
            transform: translateX(233%);
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .waiting span {
            animation: none;
        }
    }
</style>
