<script lang="ts">
    import type { Snippet } from "svelte";
    import type { NotePanelTab } from "../../../js/app/editor/NotePanelTab";
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";

    interface Props {
        tab?: NotePanelTab;
        ontab?: (tab: NotePanelTab) => void;
        // Left out where something else closes the panel.
        onclose?: () => void;
        info?: Snippet;
        relations?: Snippet;
        // Leaves out the tab of the relations.
        infoOnly?: boolean;
    }
    let {
        tab: chosen = "info",
        ontab,
        onclose,
        info,
        relations,
        infoOnly = false,
    }: Props = $props();

    const id = $props.id();
    const both: { name: NotePanelTab; label: string }[] = [
        { name: "info", label: "Info" },
        { name: "relations", label: "Relations" },
    ];
    const tabs = $derived(infoOnly ? both.slice(0, 1) : both);
    // The kept choice can name a tab that is not here.
    const tab = $derived(infoOnly ? "info" : chosen);
    let list: HTMLDivElement;

    function keys(event: KeyboardEvent): void {
        const at = tabs.findIndex((one) => one.name === tab);
        const next = {
            ArrowRight: (at + 1) % tabs.length,
            ArrowLeft: (at - 1 + tabs.length) % tabs.length,
            Home: 0,
            End: tabs.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        ontab?.(tabs[next].name);
        list.querySelectorAll<HTMLElement>('[role="tab"]')[next].focus();
    }
</script>

<section class="note-panel" aria-label="Note details">
    <div class="top">
        <div
            class="tabs"
            role="tablist"
            aria-label="Note details"
            tabindex="-1"
            bind:this={list}
            onkeydown={keys}
        >
            {#each tabs as { name, label } (name)}
                <button
                    type="button"
                    role="tab"
                    id="{id}-{name}"
                    class="tab"
                    aria-selected={tab === name}
                    aria-controls="{id}-panel"
                    tabindex={tab === name ? 0 : -1}
                    onclick={() => ontab?.(name)}
                >
                    {label}
                </button>
            {/each}
        </div>
        {#if onclose}
            <RoundButton aria-label="Close note details" onclick={onclose}>
                {#snippet icon()}<Glyph name="close" color="var(--color-quiet)" />{/snippet}
            </RoundButton>
        {/if}
    </div>
    <div class="content" role="tabpanel" id="{id}-panel" aria-labelledby="{id}-{tab}">
        {#if tab === "info"}{@render info?.()}{:else}{@render relations?.()}{/if}
    </div>
</section>

<style>
    .note-panel {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-14);
        width: var(--width-relations);
        max-width: 100%;
    }

    .top {
        --round-size: var(--size-24);
        display: flex;
        align-items: center;
        justify-content: space-between;
    }

    .tabs {
        display: flex;
        gap: var(--size-4);
    }

    .tab {
        height: var(--size-28);
        padding: 0 var(--size-11);
        border-radius: var(--radius-control);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .tab[aria-selected="true"] {
        background: var(--color-hair);
        color: var(--color-ink);
    }

    @media (hover: hover) {
        .tab:hover {
            color: var(--color-ink);
        }
    }

    @media (pointer: coarse) {
        .tab {
            height: var(--size-touch);
            padding: 0 var(--size-16);
        }
    }

    @container folium (max-width: 559.98px) {
        .tab {
            height: var(--size-touch);
            padding: 0 var(--size-16);
            font-size: var(--type-16);
        }
    }
</style>
