<script lang="ts">
    import Glyph from "../look/parts/Glyph.svelte";

    interface Props {
        // The name for a screen reader. The text beside the select is drawn by its holder.
        label: string;
        value: string;
        options: { value: string; label: string }[];
        onchange: (value: string) => void;
    }
    let { label, value, options, onchange }: Props = $props();
</script>

<span class="select">
    <select aria-label={label} onchange={(event) => onchange(event.currentTarget.value)}>
        {#each options as option (option.value)}
            <option value={option.value} selected={option.value === value}>{option.label}</option>
        {/each}
    </select>
    <span class="mark"><Glyph name="down" color="var(--color-quiet)" /></span>
</span>

<style>
    .select {
        --glyph-size: var(--size-14);
        position: relative;
        display: flex;
        max-width: 100%;
    }

    select {
        appearance: none;
        max-width: 100%;
        height: var(--size-36);
        padding: 0 var(--size-40) 0 var(--size-18);
        border: 0;
        border-radius: var(--radius-round);
        background: var(--color-lift);
        color: var(--color-ink);
        font-family: inherit;
        font-size: var(--type-13);
        font-weight: 700;
        cursor: pointer;
    }

    .mark {
        position: absolute;
        top: 0;
        right: var(--size-14);
        bottom: 0;
        display: flex;
        align-items: center;
        pointer-events: none;
    }

    @media (hover: hover) {
        select:hover {
            background: var(--color-hair);
        }
    }

    @media (pointer: coarse) {
        select {
            height: var(--size-touch);
        }
    }
</style>
