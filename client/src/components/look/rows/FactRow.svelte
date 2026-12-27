<script lang="ts">
    interface Props {
        label: string;
        value: string;
        // The share of the value that is selected.
        part?: string;
        // More about the value, for a pointer that rests on it.
        detail?: string;
    }
    let { label, value, part, detail }: Props = $props();
</script>

<div class="fact" title={detail}>
    <dt>{label}</dt>
    <dd>
        {#if part !== undefined}<span class="part">{part}</span> /{/if}
        {value}
    </dd>
</div>

<style>
    .fact {
        display: flex;
        justify-content: space-between;
        gap: var(--size-12);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    dt {
        flex: none;
        color: var(--color-quiet);
    }

    dd {
        margin: 0;
        color: var(--color-ink);
        font-variant-numeric: tabular-nums;
        text-align: end;
    }

    .part {
        color: var(--color-accent);
    }

    @container folium (max-width: 559.98px) {
        .fact {
            font-size: var(--type-16);
            line-height: var(--leading-28);
        }
    }
</style>
