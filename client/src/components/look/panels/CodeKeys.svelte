<script lang="ts">
    import type { CodeKey } from "../../../js/app/code/CodeKeysState";
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";

    interface Props {
        onkey?: (key: CodeKey) => void;
        // False while there is nothing to take back.
        canUndo?: boolean;
    }
    let { onkey, canUndo = true }: Props = $props();

    // The signs that a phone keyboard hides. A key with no text has a sign of its own.
    const keys: { key: CodeKey; label: string; text?: string }[] = [
        { key: "tab", label: "Tab", text: "Tab" },
        { key: "braces", label: "Braces", text: "{ }" },
        { key: "brackets", label: "Brackets", text: "( )" },
        { key: "square", label: "Square brackets", text: "[ ]" },
        { key: "quote", label: "Quote", text: '"' },
        { key: "equals", label: "Equals", text: "=" },
        { key: "less", label: "Less than", text: "<" },
        { key: "slash", label: "Slash", text: "/" },
        { key: "undo", label: "Undo" },
    ];

    // The focus and the keyboard of a phone stay in the code.
    function stay(event: Event): void {
        event.preventDefault();
    }
</script>

<div
    class="code-keys"
    role="toolbar"
    tabindex="-1"
    aria-label="Code keys"
    onpointerdown={stay}
    onmousedown={stay}
>
    <div class="keys">
        {#each keys as { key, label, text } (key)}
            {const off = $derived(key === "undo" && !canUndo)}
            <!-- A button that is only marked as off keeps the focus where it is. -->
            <RoundButton
                aria-label={label}
                aria-disabled={off || undefined}
                onclick={() => !off && onkey?.(key)}
            >
                {#snippet icon()}
                    {#if text}
                        <span>{text}</span>
                    {:else}
                        <Glyph name="undo" color="currentColor" />
                    {/if}
                {/snippet}
            </RoundButton>
        {/each}
    </div>
</div>

<style>
    .code-keys {
        --round-size: var(--size-touch);
        display: flex;
        flex: none;
        width: 100%;
        padding: var(--size-6) var(--size-10);
        background: var(--color-base);
    }

    .keys {
        display: flex;
        align-items: center;
        width: 100%;
        height: var(--size-48);
        padding: 0 var(--size-6);
        overflow-x: auto;
        scrollbar-width: none;
        border-radius: var(--radius-round);
        background: var(--color-lift);
    }

    /* The keys share the width, and the row scrolls to the side when it has no room. */
    .keys :global(.round) {
        flex: 1 0 auto;
        width: auto;
        min-width: var(--size-36);
        font-family: var(--font-mono);
        font-size: var(--type-16);
        white-space: nowrap;
    }

    .keys :global(.round[aria-disabled="true"]) {
        opacity: var(--opacity-disabled);
        cursor: default;
    }

    .keys :global(.round:hover:not(:disabled)) {
        background: var(--color-hair);
    }
</style>
