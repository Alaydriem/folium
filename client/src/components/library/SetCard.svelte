<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import type { ArtifactItem } from "../../js/bindings";
    import type { Api } from "../../js/app/services/Api";
    import ArtifactCard from "../look/groups/ArtifactCard.svelte";
    import type { IconName } from "../look/parts/IconName";
    import Preview from "../look/parts/Preview.svelte";
    import type { ArtifactSet } from "./ArtifactSet";
    import { ArtifactSets } from "./ArtifactSets";
    import { InView } from "./InView";
    import { LinkingNotes } from "./LinkingNotes";
    import { PictureCopy } from "./PictureCopy";
    import { StandIn } from "./StandIn";
    import { UsedIn } from "./UsedIn";

    interface Props {
        api: Api;
        repoId: string;
        // Named on the card when several notebooks are in view.
        notebook?: { name: string; color: string; icon: IconName };
        set: ArtifactSet;
        // The cover that the person chose.
        chosen: string | null;
        notesVersion: number;
        onwanted: (path: string) => void;
        onunwanted: (path: string) => void;
        picked: boolean;
        picking: boolean;
        onopen: (set: ArtifactSet, event: MouseEvent) => void;
        onmenu: (event: MouseEvent | KeyboardEvent, set: ArtifactSet) => void;
    }
    let {
        api,
        repoId,
        notebook,
        set,
        chosen,
        notesVersion,
        onwanted,
        onunwanted,
        picked,
        picking,
        onopen,
        onmenu,
    }: Props = $props();

    // The files that are asked about their notes at one time.
    const AT_ONCE = 16;

    let seen = $state(false);
    let broken = $state<string | null>(null);
    let used = $state("");
    const cover = $derived(ArtifactSets.cover(set.path, set.files, chosen));
    const count = $derived(`Set of ${set.files.length} files`);
    // Changes only when the files do, not with each new picture.
    const paths = $derived(set.files.map((file) => file.path).join("\n"));

    const watch = InView.watch((now) => (seen = now));

    // The files and the notes of the read that was started last.
    let asked = "";
    // Grows with each read, so that a newer one ends an older one.
    let latest = 0;
    onDestroy(() => (latest += 1));

    async function read(files: string[]): Promise<void> {
        const mine = ++latest;
        const notes = new Set<string>();
        for (let from = 0; from < files.length && mine === latest; from += AT_ONCE) {
            const answers = await Promise.all(
                files.slice(from, from + AT_ONCE).map((path) => LinkingNotes.of(api, repoId, path)),
            );
            answers.flat().forEach((note) => notes.add(note));
        }
        if (mine === latest) used = UsedIn.of([...notes].sort());
    }

    // The file whose picture is wanted: this card is near the screen and has none.
    const missing = $derived(seen && cover && !cover.preview ? cover.path : null);
    const changed = $derived(cover?.modified_ms);

    $effect(() => {
        // A file that changed is asked for again.
        void changed;
        const wanted = missing;
        if (!wanted) return;
        untrack(() => onwanted(wanted));
        return () => untrack(() => onunwanted(wanted));
    });

    $effect(() => {
        const wanted = `${notesVersion}\n${paths}`;
        if (!seen || wanted === asked) return;
        asked = wanted;
        void read(paths.split("\n"));
    });

    const words = $derived(
        used ? `${count}, ${used.charAt(0).toLowerCase()}${used.slice(1)}` : count,
    );
</script>

{#snippet stacked(file: ArtifactItem | undefined)}
    <span class="stack">
        <span class="edge far"></span>
        <span class="edge near"></span>
        <span class={["picture", { page: file?.kind === "Artifact", whole: PictureCopy.of(file) }]}>
            {#if file?.preview && file.preview !== broken}
                <img
                    src={file.preview}
                    alt=""
                    loading="lazy"
                    onerror={() => (broken = file.preview)}
                />
            {:else if file && !file.waits}
                <Preview kind={StandIn.of(file)} />
            {/if}
        </span>
    </span>
{/snippet}

<ArtifactCard
    class="card stacked"
    title={set.name}
    used={words}
    {notebook}
    aria-label={[set.name, notebook?.name, `set of ${set.files.length} files`]
        .filter(Boolean)
        .join(", ")}
    {@attach watch}
    {picked}
    {picking}
    onclick={(event) => onopen(set, event)}
    oncontextmenu={(event) => onmenu(event, set)}
    onkeydown={(event) => onmenu(event, set)}
>
    {#snippet picture()}
        {@render stacked(cover)}
    {/snippet}
</ArtifactCard>

<style>
    /* The two edges take their height from the picture, so the card is as tall as the others. */
    .stack {
        display: flex;
        flex: none;
        flex-direction: column;
        align-items: center;
        height: var(--height-card);
    }

    .edge {
        flex: none;
        height: var(--size-7);
        border-radius: var(--radius-card) var(--radius-card) 0 0;
    }

    .far {
        width: calc(100% - 2 * var(--size-26));
        background: var(--color-group);
    }

    .near {
        width: calc(100% - 2 * var(--size-14));
        background: var(--color-lift);
    }

    .picture {
        --preview-height: 100%;
        position: relative;
        display: block;
        flex: 1;
        width: 100%;
        min-height: 0;
        overflow: hidden;
        border-radius: var(--radius-card);
        background: var(--color-base);
    }

    img {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: top;
    }

    /* A copy holds the whole picture, on the same color as the page that it was taken from. */
    .whole {
        background: var(--color-lift);
    }

    .whole img {
        object-fit: contain;
        object-position: center;
    }

    .page img {
        object-position: top left;
    }
</style>
