<script lang="ts">
    import type { ArtifactItem } from "../../js/bindings";
    import type { Api } from "../../js/app/services/Api";
    import ArtifactCard from "../look/groups/ArtifactCard.svelte";
    import Preview from "../look/parts/Preview.svelte";
    import { LibraryFolders } from "./LibraryFolders";
    import { LinkingNotes } from "./LinkingNotes";
    import { StandIn } from "./StandIn";
    import { UsedIn } from "./UsedIn";

    interface Props {
        api: Api;
        repoId: string;
        item: ArtifactItem;
        // A new number says that the notes changed, so the notes that use the file are read again.
        notesVersion: number;
        // Called when the card is in view and has no picture.
        onwanted: (path: string) => void;
        onopen: (item: ArtifactItem) => void;
        onmenu: (event: MouseEvent | KeyboardEvent, item: ArtifactItem) => void;
    }
    let { api, repoId, item, notesVersion, onwanted, onopen, onmenu }: Props = $props();

    let seen = $state(false);
    let broken = $state<string | null>(null);
    let used = $state("");
    const title = $derived(LibraryFolders.title(item.path));
    const folder = $derived(LibraryFolders.folderName(LibraryFolders.folder(item.path)));
    const path = $derived(item.path);

    function watch(card: HTMLElement) {
        if (typeof IntersectionObserver === "undefined") {
            seen = true;
            return;
        }
        const observer = new IntersectionObserver(
            (entries) => (seen = entries.some((entry) => entry.isIntersecting)),
            { rootMargin: "200px" },
        );
        observer.observe(card);
        return () => observer.disconnect();
    }

    $effect(() => {
        if (seen && !item.preview) onwanted(item.path);
    });

    $effect(() => {
        void notesVersion;
        if (seen)
            void LinkingNotes.of(api, repoId, path).then((notes) => (used = UsedIn.of(notes)));
    });
</script>

<ArtifactCard
    class="card"
    {title}
    {used}
    aria-label={folder ? `${title}, ${folder}` : title}
    {@attach watch}
    onclick={() => onopen(item)}
    oncontextmenu={(event) => onmenu(event, item)}
    onkeydown={(event) => onmenu(event, item)}
>
    {#snippet picture()}
        <span class={["picture", { page: item.kind === "Artifact" }]}>
            {#if item.preview && item.preview !== broken}
                <img
                    src={item.preview}
                    alt=""
                    loading="lazy"
                    onerror={() => (broken = item.preview)}
                />
            {:else}
                <Preview kind={StandIn.of(item)} />
            {/if}
        </span>
    {/snippet}
</ArtifactCard>

<style>
    .picture {
        --preview-height: 100%;
        position: relative;
        display: block;
        flex: none;
        height: var(--height-card);
        overflow: hidden;
        border-radius: var(--radius-card);
        background: var(--color-lift);
    }

    img {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: top;
    }

    /* The title of a page is at its left edge. */
    .page img {
        object-position: top left;
    }
</style>
