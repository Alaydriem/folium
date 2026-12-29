<script lang="ts">
    import { tick, untrack } from "svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import RepoTile from "../look/parts/RepoTile.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import type { PhoneLine } from "./PhoneLine";

    // The folders above a place, each a button, and the line of the folder in view.
    interface Props {
        // The name of the path for a screen reader.
        label: string;
        names: { key: string; text: string; onpick: () => void }[];
        // The last name is the place itself, not one above it.
        here?: boolean;
        line?: PhoneLine | null;
        onback?: () => void;
        onsearch?: () => void;
    }
    let { label, names, here = false, line = null, onback, onsearch }: Props = $props();

    let path = $state<HTMLElement>();

    // A long path slides sideways and keeps its end in view.
    $effect(() => {
        void names.map((name) => name.key).join();
        void tick().then(() => path && (path.scrollLeft = path.scrollWidth));
    });
</script>

<div class={["bar", { over: line }]}>
    {#if onback}
        <RoundButton aria-label="Back" onclick={onback}>
            {#snippet icon()}<Glyph name="back" color="currentColor" />{/snippet}
        </RoundButton>
    {/if}
    <nav class={["path", { here }]} aria-label={label} bind:this={path}>
        {#each names as name, at (name.key)}
            {#if at > 0}
                <span class="between"><Glyph name="right" color="var(--color-quiet)" /></span>
            {/if}
            <button type="button" class="name" onclick={name.onpick}>
                <bdi>{name.text}</bdi>
            </button>
        {/each}
    </nav>
    {#if onsearch}
        <RoundButton aria-label="Search" onclick={onsearch} />
    {/if}
</div>
{#if line}
    {#key line.key}
        {const menu = untrack(() => line!.menu)}
        <button
            type="button"
            class="line"
            aria-label="Close {line.name}"
            aria-expanded="true"
            onclick={line.onclose}
            {@attach menu}
        >
            <span class="arrow"><Glyph name="down" color="var(--color-quiet)" /></span>
            {#if line.tile}
                <RepoTile color={line.tile.color} icon={line.tile.icon} />
            {:else if line.mark}
                <Glyph name={line.mark.glyph} color={line.mark.color} />
            {/if}
            <span class="words">{line.name}</span>
            {#if line.detail}<span class="detail">{line.detail}</span>{/if}
        </button>
    {/key}
{/if}

<style>
    .bar {
        --round-size: var(--size-touch);
        --glyph-size: var(--size-22);
        display: flex;
        flex: none;
        align-items: center;
        height: var(--size-touch);
    }

    /* At the top of the screen it is as high as the title bar, whose buttons the status bar of
       a phone leaves free. */
    .over {
        height: var(--height-bar-phone);
    }

    /* The first name stands as far from the edge as the title of the page. */
    .over .path {
        padding: 0 var(--size-4);
    }

    .path {
        --glyph-size: var(--size-12);
        display: flex;
        flex: 1;
        align-items: center;
        gap: var(--size-4);
        min-width: 0;
        overflow-x: auto;
        scrollbar-width: none;
    }

    .between {
        display: flex;
        flex: none;
    }

    .name {
        flex: none;
        min-width: var(--size-touch);
        min-height: var(--size-touch);
        padding: 0 var(--size-4);
        color: var(--color-accent);
        font-size: var(--type-14);
        white-space: nowrap;
    }

    .here .name:last-of-type {
        color: var(--color-ink);
    }

    .line {
        --glyph-size: var(--size-22);
        --tile-size: var(--size-34);
        --tile-mark: var(--size-18);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-14);
        width: 100%;
        height: var(--size-50);
        padding: 0 var(--size-18);
        border-radius: var(--radius-row-large);
        background: var(--color-lift);
        color: var(--color-ink);
        text-align: left;
    }

    .arrow {
        --glyph-size: var(--size-12);
        display: flex;
        flex: none;
    }

    .words {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        font-size: var(--type-16);
        font-weight: 700;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .detail {
        flex: none;
        color: var(--color-quiet);
        font-size: var(--type-14);
    }
</style>
