<script lang="ts">
    import Glyph from "../parts/Glyph.svelte";

    interface Props {
        title: string;
        reason: string;
        onopen?: () => void;
    }
    let { title, reason, onopen }: Props = $props();
</script>

<button type="button" onclick={onopen}>
    <Glyph name="alert" color="var(--color-sun)" />
    <span class="words">
        <span class="title">{title}</span>
        <span class="reason">{reason}</span>
    </span>
</button>

<style>
    button {
        display: flex;
        align-items: center;
        gap: var(--size-10);
        width: 100%;
        min-height: var(--size-touch);
        margin-bottom: var(--size-8);
        padding: var(--size-8) var(--size-14);
        border-radius: var(--radius-row-large);
        background: var(--color-lift);
        text-align: left;
    }

    .words {
        display: flex;
        flex-wrap: wrap;
        column-gap: var(--size-10);
        min-width: 0;
        font-size: var(--type-13);
        line-height: var(--leading-20);
        overflow-wrap: anywhere;
    }

    .title {
        color: var(--color-sun);
        font-weight: 700;
    }

    .reason {
        color: var(--color-soft);
    }

    @media (hover: hover) {
        button:hover {
            background: var(--color-hair);
        }
    }

    button:active {
        background: var(--color-press);
    }

    @container folium (max-width: 559.98px) {
        button {
            margin-bottom: 0;
            border-radius: 0;
        }

        .words {
            flex-direction: column;
        }
    }
</style>
