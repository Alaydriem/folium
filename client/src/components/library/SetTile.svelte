<script lang="ts">
    import { untrack } from "svelte";
    import type { Attachment } from "svelte/attachments";
    import type { ArtifactItem } from "../../js/bindings";
    import Preview from "../look/parts/Preview.svelte";
    import { InView } from "./InView";
    import { LibraryFolders } from "./LibraryFolders";
    import { StandIn } from "./StandIn";

    // One file of a set: its picture, small, with its name under it.
    interface Props {
        item: ArtifactItem;
        // The search of the library found this file.
        match: boolean;
        menu: Attachment<HTMLElement>;
        onwanted: (path: string) => void;
        onunwanted: (path: string) => void;
        onopen: (item: ArtifactItem) => void;
    }
    let { item, match, menu, onwanted, onunwanted, onopen }: Props = $props();

    let seen = $state(false);
    let broken = $state<string | null>(null);

    const watch = InView.watch((now) => (seen = now));

    // The file whose picture is wanted: this card is near the screen and has none.
    const missing = $derived(seen && !item.preview ? item.path : null);
    const changed = $derived(item.modified_ms);

    $effect(() => {
        // A file that changed is asked for again.
        void changed;
        const wanted = missing;
        if (!wanted) return;
        untrack(() => onwanted(wanted));
        return () => untrack(() => onunwanted(wanted));
    });
</script>

<button
    type="button"
    class="tile"
    data-set-tile={item.path}
    data-match={match || undefined}
    {@attach watch}
    {@attach menu}
    onclick={() => onopen(item)}
>
    <span class="face">
        {#if seen && item.preview && item.preview !== broken}
            <img
                class={{ page: item.kind === "Artifact" }}
                src={item.preview}
                alt=""
                onerror={() => (broken = item.preview)}
            />
        {:else if !item.waits}
            <Preview kind={StandIn.of(item)} />
        {/if}
    </span>
    <span class="name">{LibraryFolders.title(item.path)}</span>
</button>

<style>
    .tile {
        display: flex;
        flex-direction: column;
        gap: var(--size-6);
        width: 100%;
        min-width: 0;
        border-radius: var(--radius-row);
    }

    .face {
        --preview-height: 100%;
        --preview-radius: var(--radius-row);
        display: flex;
        align-items: center;
        justify-content: center;
        height: var(--size-62);
        overflow: hidden;
        border-radius: var(--radius-row);
        background: var(--color-lift);
    }

    img {
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
    }

    .page {
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: top left;
    }

    .name {
        overflow: hidden;
        color: var(--color-soft);
        font-size: var(--type-12);
        line-height: var(--leading-18);
        white-space: nowrap;
        text-overflow: ellipsis;
        text-align: center;
    }

    [data-match] .face {
        box-shadow: inset 0 0 0 var(--size-2) var(--color-accent);
    }

    [data-match] .name {
        color: var(--color-accent);
    }

    @media (hover: hover) {
        .tile:hover .name {
            text-decoration: underline;
        }
    }
</style>
