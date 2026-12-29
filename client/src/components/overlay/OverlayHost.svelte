<script lang="ts">
    import { onMount } from "svelte";
    import type { Overlays } from "../../js/app/overlay/Overlays";
    import MenuView from "./MenuView.svelte";
    import PanelView from "./PanelView.svelte";
    import QuestionView from "./QuestionView.svelte";

    interface Props {
        overlays: Overlays;
    }
    let { overlays }: Props = $props();

    const store = $derived(overlays.store);
    const menu = $derived(store.menu);
    const question = $derived(store.question);
    const panel = $derived(store.panel);

    let host: HTMLDivElement;

    onMount(() => {
        const attached = store;
        attached.attach(host);
        return () => {
            attached.detach();
            overlays.toast.destroy();
        };
    });
</script>

<div class="host" bind:this={host}>
    {#if $menu}
        {#key $menu.id}
            <MenuView menu={$menu} {store} />
        {/key}
    {/if}
    {#if $panel}
        {#key $panel.id}
            <PanelView panel={$panel} close={() => store.closePanel()} />
        {/key}
    {/if}
    {#if $question}
        {#key $question.id}
            <QuestionView question={$question} />
        {/key}
    {/if}
</div>

<style>
    .host {
        position: absolute;
        inset: 0;
        z-index: var(--layer-menu);
        overflow: hidden;
        pointer-events: none;
    }

    .host > :global(*) {
        pointer-events: auto;
    }

    .host > :global(.folium-toast) {
        position: absolute;
        bottom: calc(var(--size-24) + var(--inset-bottom));
        left: 50%;
        z-index: var(--layer-toast);
        display: flex;
        align-items: center;
        gap: var(--size-14);
        max-width: calc(100% - 2 * var(--size-12));
        padding: var(--size-10) var(--size-18);
        border-radius: var(--radius-card);
        background: var(--color-lift);
        box-shadow: var(--shadow-pop);
        color: var(--color-ink);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        transform: translateX(-50%);
        opacity: 0;
        pointer-events: none;
        transition: opacity var(--motion-panel) var(--motion-ease);
    }

    .host > :global(.folium-toast.is-on) {
        opacity: 1;
        pointer-events: auto;
    }

    /* A phone has its bars at the bottom, and the message stands above the one that shows.
       Its width is that of its words, so that it stays low. */
    @container folium (max-width: 559.98px) {
        .host > :global(.folium-toast) {
            width: max-content;
        }

        :global(.frame:has([data-bar="dock"], [data-bar="selection"]))
            > .host
            > :global(.folium-toast) {
            bottom: calc(max(var(--size-24), var(--inset-bottom)) + var(--size-76));
        }

        :global(.frame:has([data-bar="steps"])) > .host > :global(.folium-toast) {
            bottom: calc(max(var(--size-8), var(--inset-bottom)) + var(--size-66));
        }

        :global(.frame:has([data-bar="edit"])) > .host > :global(.folium-toast) {
            bottom: calc(var(--inset-bottom) + var(--size-66));
        }

        :global(.frame:has([data-bar="foot"])) > .host > :global(.folium-toast) {
            bottom: calc(max(var(--size-14), var(--inset-bottom)) + var(--size-38));
        }
    }

    .host :global(.folium-toast-action) {
        display: flex;
        align-items: center;
        transition: background-color var(--motion-fast) var(--motion-ease);
        flex: none;
        justify-content: center;
        min-width: var(--size-24);
        min-height: var(--size-24);
        color: var(--color-accent);
        font-weight: 700;
    }
</style>
