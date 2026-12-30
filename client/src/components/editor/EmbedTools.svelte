<script lang="ts">
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";

    interface Props {
        // Makes a handle of the element. Not for a picture in a line of text.
        grip?: (element: HTMLElement) => void;
        // At the right of the picture, not over it.
        beside?: boolean;
        onremove: () => void;
    }
    let { grip, beside = false, onremove }: Props = $props();

    const stay = (event: MouseEvent) => event.preventDefault();
</script>

<!-- The controls of a picture. -->
<span class={["cm-embed-tools", { beside }]}>
    {#if grip}
        <span class="grip" {@attach grip}>
            <RoundButton kind="raised" aria-label="Move" title="Move" onmousedown={stay}>
                {#snippet icon()}<Glyph name="grip" />{/snippet}
            </RoundButton>
        </span>
    {/if}
    <RoundButton
        kind="raised"
        aria-label="Remove from note"
        title="Remove from note"
        onmousedown={stay}
        onclick={onremove}
    >
        {#snippet icon()}<Glyph name="trash" />{/snippet}
    </RoundButton>
</span>

<style>
    .cm-embed-tools {
        position: absolute;
        top: var(--size-8);
        right: var(--size-8);
        display: flex;
        gap: var(--size-6);
    }

    /* The room between them belongs to the controls, so that the mouse does not leave on its way. */
    .beside {
        top: 0;
        right: auto;
        left: 100%;
        padding-left: var(--size-8);
    }

    .grip :global(button) {
        cursor: grab;
        touch-action: none;
    }
</style>
