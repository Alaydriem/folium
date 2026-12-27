<script lang="ts">
    import type { HTMLButtonAttributes } from "svelte/elements";

    interface Props extends Omit<HTMLButtonAttributes, "onchange"> {
        on?: boolean;
        // The name for a screen reader. The text beside the switch is drawn by its holder.
        label: string;
        onchange?: (on: boolean) => void;
    }
    let { on = true, label, onchange, class: extra, ...rest }: Props = $props();
</script>

<button
    type="button"
    role="switch"
    {...rest}
    class={["switch", { on }, extra]}
    aria-label={label}
    aria-checked={on}
    onclick={() => onchange?.(!on)}
>
    <span class="track"><span class="knob"></span></span>
</button>

<style>
    .switch {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        border-radius: var(--radius-round);
    }

    .track {
        display: flex;
        width: var(--size-42);
        height: var(--size-25);
        padding: var(--size-3);
        border-radius: var(--radius-round);
        background: var(--color-hair);
    }

    .knob {
        width: var(--size-19);
        height: var(--size-19);
        border-radius: var(--radius-round);
        background: var(--color-soft);
    }

    .on .track {
        justify-content: flex-end;
        background: var(--color-accent);
    }

    .on .knob {
        background: var(--color-on-accent);
    }

    @media (hover: hover) {
        .switch:not(.on):hover:not(:disabled) .track {
            background: var(--color-press);
        }

        .on:hover:not(:disabled) .track {
            background: var(--color-accent-hover);
        }
    }

    .switch:not(.on):active:not(:disabled) .track {
        background: var(--color-press);
    }

    .on:active:not(:disabled) .track {
        background: var(--color-accent-press);
    }

    @media (pointer: coarse) {
        .switch {
            min-width: var(--size-touch);
            min-height: var(--size-touch);
        }
    }
</style>
