<script lang="ts">
    import { onDestroy, untrack, type Snippet } from "svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { ShellContext } from "../shell/ShellContext";
    import { TabLook } from "../shell/TabLook";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import Glyph from "../look/parts/Glyph.svelte";
    import type { GlyphName } from "../look/parts/GlyphName";
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { LibraryFolders } from "./LibraryFolders";
    import { LinkingNotes } from "./LinkingNotes";

    interface Props {
        repoId: string;
        path: string;
        kind?: "Artifact" | "Image";
        children?: Snippet;
        status?: Snippet;
    }
    let { repoId, path, kind = "Artifact", children, status }: Props = $props();

    const services = ShellContext.use();
    const phone = PhoneContext.find();
    let notes = $state<string[]>([]);
    // The place of the file, with the folder of the pictures by its plain name.
    const place = $derived(path.replace(`${LibraryFolders.ATTACHMENTS}/`, "Attachments/"));
    const glyph: GlyphName = $derived(kind === "Image" ? "image" : "artifact");
    const linked = $derived(`Linked from ${notes.length} ${notes.length === 1 ? "note" : "notes"}`);

    async function read(): Promise<void> {
        notes = await LinkingNotes.of(services.api, repoId, path);
    }

    let unlisten: (() => void) | null = null;
    let gone = false;
    void read();
    void services.events
        .onRepoChanged((changed) => {
            if (changed.repo_id === repoId && changed.paths.some((at) => at.endsWith(".md"))) {
                void read();
            }
        })
        .then((stop) => {
            if (gone) stop();
            else unlisten = stop;
        });
    onDestroy(() => {
        gone = true;
        unlisten?.();
    });

    function open(note: string): void {
        void services.tabs.open({ kind: "note", repoId, path: note }, { newTab: true });
    }

    const builder = new MenuBuilder(services);
    // "Move to" and "Copy link" read the folders and names of the repo.
    void services.tree.load(untrack(() => repoId));

    function more(event: MouseEvent): void {
        const entry = {
            path,
            name: path.slice(path.lastIndexOf("/") + 1),
            kind,
            modified_ms: 0,
            note_count: 0,
            ignored: false,
        };
        services.overlays.contextMenu.open(event, TabLook.name(path), builder.entry(repoId, entry));
    }

    function pick(event: MouseEvent): void {
        if (notes.length === 1) return open(notes[0]);
        services.overlays.contextMenu.open(
            event,
            "Linked from",
            notes.map((note) => ({
                label: TabLook.name(note),
                icon: "note" as const,
                pick: () => open(note),
            })),
        );
    }
</script>

<header class="bar">
    <span class="back">
        <RoundButton aria-label="Back" onclick={() => void phone?.back()}>
            {#snippet icon()}<Glyph name="back" />{/snippet}
        </RoundButton>
    </span>
    <span class="kind"><Glyph name={glyph} color="var(--color-clay)" /></span>
    <div class="names">
        <h2>{LibraryFolders.title(path)}</h2>
        <span class="place">{place}</span>
    </div>
    <span class="space"></span>
    {@render status?.()}
    {#if notes.length > 0}
        <PillButton class="linked" kind="quiet" onclick={pick}>
            {#snippet icon()}<Glyph name="link" />{/snippet}
            <span class="words">{linked}</span>
        </PillButton>
    {/if}
    {@render children?.()}
    <RoundButton aria-label="More for {TabLook.name(path)}" aria-haspopup="menu" onclick={more}>
        {#snippet icon()}<Glyph name="more" />{/snippet}
    </RoundButton>
</header>

<style>
    .bar {
        --glyph-size: var(--size-18);
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--size-12);
        min-height: var(--size-52);
        padding: 0 var(--size-12) 0 var(--size-24);
        background: var(--color-surface);
    }

    .back {
        display: none;
        flex: none;
    }

    .kind {
        display: flex;
        flex: none;
    }

    .names {
        display: flex;
        align-items: baseline;
        gap: var(--size-12);
        min-width: 0;
    }

    h2,
    .place {
        min-width: 0;
        margin: 0;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    h2 {
        flex: 0 1 auto;
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .place {
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .space {
        flex: 1;
    }

    /* A narrow bar has room for the name, not for the place too. */
    @container folium (max-width: 899.98px) {
        .place {
            display: none;
        }
    }

    @container folium (max-width: 559.98px) {
        .bar {
            gap: var(--size-4);
            padding: 0 var(--size-8);
        }

        .back {
            display: flex;
        }

        .kind {
            display: none;
        }

        .names {
            flex-direction: column;
            align-items: flex-start;
            gap: 0;
        }

        .bar :global(.linked) {
            padding: 0 var(--size-12);
        }

        .words {
            position: absolute;
            width: var(--size-1);
            height: var(--size-1);
            overflow: hidden;
            clip-path: inset(50%);
        }
    }
</style>
