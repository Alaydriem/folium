<script lang="ts">
    import type { Snippet } from "svelte";
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";

    interface Props {
        onlink?: () => void;
        onlist?: () => void;
        oncheck?: () => void;
        onbold?: () => void;
        onartifact?: () => void;
        onattach?: () => void;
        onundo?: () => void;
        // True where only bold and undo can work.
        textOnly?: boolean;
        // False for a file in no notebook, where nothing can be linked or added.
        notebook?: boolean;
        // Takes the place of the usual tools.
        children?: Snippet;
    }
    let {
        onlink,
        onlist,
        oncheck,
        onbold,
        onartifact,
        onattach,
        onundo,
        textOnly = false,
        notebook = true,
        children,
    }: Props = $props();

    const all = [
        { label: "Link", glyph: "link", run: () => onlink?.() },
        { label: "List", glyph: "bullets", run: () => onlist?.() },
        { label: "Check box", glyph: "task", run: () => oncheck?.() },
        { label: "Bold", glyph: "bold", run: () => onbold?.() },
        { label: "Artifact", glyph: "artifact", run: () => onartifact?.() },
        { label: "Attach file", glyph: "attach", run: () => onattach?.() },
        { label: "Undo", glyph: "undo", run: () => onundo?.() },
    ] as const;
    const added: string[] = ["Link", "Artifact", "Attach file"];
    const tools = $derived(all.filter((tool) => notebook || !added.includes(tool.label)));
</script>

<!-- A press keeps the focus in the text, so the keyboard stays up. -->
<div
    class="edit-bar"
    role="toolbar"
    tabindex="-1"
    aria-label="Edit"
    onpointerdown={(event) => event.preventDefault()}
>
    <div class="tools">
        {#if children}
            {@render children()}
        {:else}
            {#each tools as tool (tool.label)}
                {const off = $derived(textOnly && tool.label !== "Bold" && tool.label !== "Undo")}
                <!-- A button that is only marked as off keeps the focus where it is. -->
                <RoundButton
                    aria-label={tool.label}
                    aria-disabled={off || undefined}
                    onclick={() => !off && tool.run()}
                >
                    {#snippet icon()}<Glyph name={tool.glyph} color="currentColor" />{/snippet}
                </RoundButton>
            {/each}
        {/if}
    </div>
</div>

<style>
    .edit-bar {
        --round-size: var(--size-44);
        --glyph-size: var(--size-22);
        display: flex;
        flex: none;
        width: 100%;
        padding: var(--size-6) var(--size-10);
        background: var(--color-base);
    }

    .tools {
        display: flex;
        align-items: center;
        justify-content: space-around;
        width: 100%;
        height: var(--size-48);
        border-radius: var(--radius-round);
        background: var(--color-lift);
    }

    /* The tools for a selection use the whole width, and scroll where they have no room. */
    .tools :global(.format-tools) {
        width: 100%;
    }

    .tools :global(.format-tools .row) {
        justify-content: safe space-between;
        width: 100%;
        padding: 0 var(--size-6);
        border-radius: var(--radius-round);
    }

    .tools :global(.round[aria-disabled="true"]) {
        opacity: var(--opacity-disabled);
        cursor: default;
    }

    .tools :global(.round:hover:not(:disabled)) {
        background: var(--color-hair);
    }
</style>
