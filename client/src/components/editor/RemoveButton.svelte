<script lang="ts">
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";

    interface Props {
        onremove: () => void;
    }
    let { onremove }: Props = $props();
</script>

<span class="cm-remove">
    <RoundButton
        kind="raised"
        aria-label="Remove from note"
        title="Remove from note"
        onmousedown={(event: MouseEvent) => event.preventDefault()}
        onclick={onremove}
    >
        {#snippet icon()}<Glyph name="trash" />{/snippet}
    </RoundButton>
</span>

<style>
    .cm-remove {
        position: absolute;
        top: var(--size-8);
        right: var(--size-8);
    }

    /* The head of a card has its own buttons in the upper corner. */
    :global(.cm-page) > .cm-remove {
        top: auto;
        bottom: var(--size-18);
        right: var(--size-12);
    }
</style>
