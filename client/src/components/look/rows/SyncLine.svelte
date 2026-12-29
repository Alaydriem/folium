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
        // Shows "Set up sync" below the words.
        onsetup?: () => void;
    }
    let {
        state = "done",
        text,
        settings = true,
        settingsLabel = "Settings",
        onopen,
        onsettings,
        onsetup,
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
        <div
            class={["status", { offers: onsetup }]}
            role="status"
            aria-live={state === "done" ? "off" : "polite"}
        >
            {#if onopen}
                <button type="button" class="open" onclick={onopen}>{@render content()}</button>
            {:else}
                <span class="open">{@render content()}</span>
            {/if}
            {#if onsetup}
                <button type="button" class="setup" onclick={onsetup}>Set up sync</button>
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
        min-height: var(--size-32);
        padding: 0 var(--size-9) 0 0;
    }

    .status,
    .open {
        display: flex;
        flex: 1;
        align-items: center;
        gap: var(--size-10);
        min-width: 0;
        min-height: var(--size-32);
    }

    .offers {
        flex-direction: column;
        align-items: stretch;
        gap: 0;
    }

    .offers .open {
        flex: none;
    }

    /* Stands below the words, past the icon. */
    .setup {
        align-self: flex-start;
        min-height: var(--size-32);
        padding: 0 var(--size-9) 0 calc(var(--size-9) + var(--size-18) + var(--size-10));
        border-radius: var(--radius-row);
        color: var(--color-accent);
        font-size: var(--type-13);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .open {
        padding: 0 var(--size-9);
        border-radius: var(--radius-row);
    }

    .text {
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        overflow-wrap: anywhere;
        text-align: start;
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
        .sync,
        .status,
        .open,
        .setup {
            min-height: var(--size-touch);
        }
    }
</style>
