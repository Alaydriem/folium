<script lang="ts">
    interface Props {
        // The name for a screen reader.
        label: string;
        value: number;
        min: number;
        max: number;
        step?: number;
        // The value with its unit, shown after the track and read out.
        text: string;
        disabled?: boolean;
        // Called while the knob moves.
        oninput?: (value: number) => void;
        // Called when the knob is let go, and after each key.
        onchange?: (value: number) => void;
    }
    let {
        label,
        value,
        min,
        max,
        step = 1,
        text,
        disabled = false,
        oninput,
        onchange,
    }: Props = $props();
</script>

<div class={["slider", { off: disabled }]}>
    <input
        type="range"
        aria-label={label}
        aria-valuetext={text}
        {min}
        {max}
        {step}
        {value}
        {disabled}
        oninput={(event) => oninput?.(event.currentTarget.valueAsNumber)}
        onchange={(event) => onchange?.(event.currentTarget.valueAsNumber)}
    />
    <span class="number" aria-hidden="true">{text}</span>
</div>

<style>
    .slider {
        display: flex;
        align-items: center;
        gap: var(--size-14);
        width: 100%;
    }

    input {
        appearance: none;
        flex: 1;
        min-width: 0;
        height: var(--size-22);
        cursor: pointer;
    }

    input::-webkit-slider-runnable-track {
        height: var(--size-4);
        border-radius: var(--radius-round);
        background: var(--color-hair);
    }

    input::-webkit-slider-thumb {
        appearance: none;
        width: var(--size-18);
        height: var(--size-18);
        /* In the middle of the thinner track. */
        margin-top: calc(-1 * var(--size-7));
        border-radius: var(--radius-round);
        background: var(--color-accent);
    }

    input:disabled {
        cursor: default;
    }

    input:disabled::-webkit-slider-thumb {
        background: var(--color-quiet);
    }

    .number {
        flex: none;
        min-width: var(--size-62);
        color: var(--color-soft);
        font-family: var(--font-mono);
        font-size: var(--type-13);
        text-align: end;
    }

    .off .number {
        color: var(--color-quiet);
    }

    @media (pointer: coarse) {
        input {
            height: var(--size-touch);
        }
    }
</style>
