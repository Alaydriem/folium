<script lang="ts">
    import type { Snippet } from "svelte";
    import PillButton from "../parts/PillButton.svelte";
    import BottomSheet from "./BottomSheet.svelte";

    interface Props {
        // Where the idea is saved.
        place?: string;
        onsave?: () => void;
        onclose?: () => void;
        // The text of the idea: a field in the app.
        children?: Snippet;
        save?: Snippet;
        keyboard?: Snippet;
        // A row of buttons above the foot.
        tools?: Snippet;
        // Takes the place of the words that say where the idea is saved.
        where?: Snippet;
    }
    let { place = "", onsave, onclose, children, save, keyboard, tools, where }: Props = $props();
</script>

<BottomSheet title="New idea" {onclose} below={keyboard}>
    <div class="text">{@render children?.()}</div>
    {@render tools?.()}
    <div class="foot">
        <span class="place">
            {#if where}{@render where()}{:else}{place}{/if}
        </span>
        {#if save}
            {@render save()}
        {:else}
            <PillButton on="lift" label="Save" aria-label="Save idea" onclick={onsave} />
        {/if}
    </div>
</BottomSheet>

<style>
    .text {
        width: 100%;
        min-height: var(--height-idea-text);
        padding: var(--size-6) var(--size-10) 0;
        color: var(--color-ink);
        font-size: var(--type-17);
        line-height: var(--size-28);
        overflow-wrap: anywhere;
    }

    .foot {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-14);
        width: 100%;
        padding-left: var(--size-10);
    }

    /* Quiet text is too faint on the lift ground. */
    .place {
        flex: 1;
        min-width: 0;
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--size-19);
    }
</style>
