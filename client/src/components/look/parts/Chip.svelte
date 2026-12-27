<script lang="ts">
    import type { HTMLButtonAttributes } from "svelte/elements";

    interface Props extends HTMLButtonAttributes {
        label: string;
        selected?: boolean;
    }
    let { label, selected = false, class: extra, ...rest }: Props = $props();
</script>

<button type="button" {...rest} class={["chip", { selected }, extra]} aria-pressed={selected}>
    {label}
</button>

<style>
    .chip {
        flex: none;
        height: var(--size-34);
        padding: 0 var(--size-15);
        border-radius: var(--radius-round);
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        white-space: nowrap;
    }

    @media (hover: hover) {
        .chip:hover:not(.selected, :disabled) {
            background: var(--color-lift);
        }
    }

    .chip:active:not(.selected, :disabled) {
        background: var(--color-hair);
    }

    .selected {
        background: var(--color-accent-wash);
        color: var(--color-accent);
    }

    @media (pointer: coarse) {
        .chip {
            min-width: var(--size-touch);
            min-height: var(--size-touch);
        }
    }
</style>
