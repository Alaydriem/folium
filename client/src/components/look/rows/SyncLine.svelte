<script lang="ts">
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";
    import { SyncLineLook } from "./SyncLineLook";
    import type { SyncLineState } from "./SyncLineState";

    interface Props {
        // Null leaves only the settings button.
        state?: SyncLineState | null;
        // Takes the place of the usual words, such as for the age of the last sync.
        text?: string;
        // Shows the settings button.
        settings?: boolean;
        // The name of that button for a screen reader.
        settingsLabel?: string;
        // When given, the words are a button, such as for a decision that waits.
        onopen?: () => void;
        onsettings?: () => void;
    }
    let {
        state = "done",
        text,
        settings = true,
        settingsLabel = "Settings",
        onopen,
        onsettings,
    }: Props = $props();

    const look = $derived(state ? SyncLineLook.all[state] : null);
</script>

{#snippet content()}
    {#if look}
        <Glyph name={look.glyph} color={look.color} />
        <span class="text">{text ?? look.text}</span>
    {/if}
{/snippet}

<div class={["sync", state]}>
    <!-- A passing minute is not news, so the resting state is not announced. -->
    {#if state}
        <div class="status" role="status" aria-live={state === "done" ? "off" : "polite"}>
            {#if onopen}
                <button type="button" class="open" onclick={onopen}>{@render content()}</button>
            {:else}
                <span class="open">{@render content()}</span>
            {/if}
        </div>
    {/if}
    {#if settings}
        <RoundButton aria-label={settingsLabel} onclick={onsettings}>
            {#snippet icon()}<Glyph name="settings" />{/snippet}
        </RoundButton>
    {/if}
</div>

<style>
    .sync {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: flex-end;
        gap: var(--size-10);
        width: 100%;
        height: var(--size-32);
        padding: 0 var(--size-9) 0 0;
    }

    .status,
    .open {
        display: flex;
        flex: 1;
        align-items: center;
        gap: var(--size-10);
        min-width: 0;
        height: 100%;
    }

    .open {
        padding: 0 var(--size-9);
        border-radius: var(--radius-row);
    }

    .text {
        overflow: hidden;
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .question .text {
        color: var(--color-sun);
    }

    @media (hover: hover) {
        .open:hover {
            background: var(--color-lift);
        }
    }

    @media (pointer: coarse) {
        .sync {
            height: var(--size-touch);
        }
    }
</style>
