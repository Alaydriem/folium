<script lang="ts">
    import { untrack } from "svelte";
    import type { ArtifactItem } from "../../js/bindings";
    import type { Api } from "../../js/app/services/Api";
    import ArtifactCard from "../look/groups/ArtifactCard.svelte";
    import ArtifactPicture from "./ArtifactPicture.svelte";
    import type { IconName } from "../look/parts/IconName";
    import { InView } from "./InView";
    import { LibraryFolders } from "./LibraryFolders";
    import { LinkingNotes } from "./LinkingNotes";
    import { UsedIn } from "./UsedIn";

    interface Props {
        api: Api;
        repoId: string;
        // Named on the card when several notebooks are in view.
        notebook?: { name: string; color: string; icon: IconName };
        item: ArtifactItem;
        // A new number says that the notes changed, so the notes that use the file are read again.
        notesVersion: number;
        // Called when the card is in view and has no picture.
        onwanted: (path: string) => void;
        // Called when such a card leaves the screen.
        onunwanted: (path: string) => void;
        picked: boolean;
        picking: boolean;
        onopen: (item: ArtifactItem, event: MouseEvent) => void;
        onmenu: (event: MouseEvent | KeyboardEvent, item: ArtifactItem) => void;
    }
    let {
        api,
        repoId,
        notebook,
        item,
        notesVersion,
        onwanted,
        onunwanted,
        picked,
        picking,
        onopen,
        onmenu,
    }: Props = $props();

    let seen = $state(false);
    let used = $state("");
    const title = $derived(LibraryFolders.title(item.path));
    const folder = $derived(LibraryFolders.folderName(LibraryFolders.folder(item.path)));
    const path = $derived(item.path);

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
    {notebook}
    aria-label={[title, notebook?.name, folder].filter(Boolean).join(", ")}
    {@attach watch}
    {picked}
    {picking}
    onclick={(event) => onopen(item, event)}
    oncontextmenu={(event) => onmenu(event, item)}
    onkeydown={(event) => onmenu(event, item)}
>
    {#snippet picture()}
        <ArtifactPicture {item} code={{ api, repoId, seen }} />
    {/snippet}
</ArtifactCard>
