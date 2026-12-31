<script lang="ts">
    import { onDestroy, untrack, type Snippet } from "svelte";
    import { readable } from "svelte/store";
    import { PhoneContext } from "../phone/PhoneContext";
    import { PhoneMenus } from "../phone/PhoneMenus";
    import { ShellContext } from "../shell/ShellContext";
    import { TabLook } from "../shell/TabLook";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { Menu } from "../../js/app/overlay/Menu";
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
    // Only in a narrow window is this the top bar of the window.
    const small = phone?.small ?? readable(false);
    let notes = $state<string[]>([]);
    // The place of the file, with the folder of the pictures by its plain name.
    const place = $derived(path.replace(`${LibraryFolders.ATTACHMENTS}/`, "Attachments/"));
    const glyph: GlyphName = $derived(kind === "Image" ? "image" : "artifact");
    // The folders of the file, for the second line of a phone.
    const folders = $derived(TabLook.folders(place));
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
    // "Copy link" reads the names of the repo.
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
        // A picture on a phone has the menu that the other files of a phone have.
        const small = kind === "Image" && phone?.narrow;
        const lines = small
            ? new PhoneMenus(services).entry(repoId, entry)
            : builder.entry(repoId, entry);
        // The file is open already.
        const menu = lines.filter((one) => !Menu.isItem(one) || one.label !== "Open");
        const about = small ? { detail: folders, kind: "image" as const } : {};
        services.overlays.contextMenu.open(event, TabLook.name(path), menu, about);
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

<header class="bar" {@attach $small ? services.drag?.bar : null}>
    <span class="back">
        <RoundButton aria-label="Back" onclick={() => void phone?.back()}>
            {#snippet icon()}<Glyph name="back" />{/snippet}
        </RoundButton>
    </span>
    <span class="kind"><Glyph name={glyph} color="var(--color-clay)" /></span>
    <div class="names">
        <h2>{LibraryFolders.title(path)}</h2>
        <span class="place">{place}</span>
        {#if folders}<span class="folders"><bdi>{folders}</bdi></span>{/if}
    </div>
    <span class="space"></span>
    {@render status?.()}
    {#if notes.length > 0}
        <PillButton class="linked" kind="quiet" title={linked} onclick={pick}>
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
        /* One side of two is much narrower than the window. */
        container: screen-bar / inline-size;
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

    /* The place gives up its room long before the name does. */
    .place {
        flex: 0 1000 auto;
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .space {
        flex: 1;
    }

    .folders {
        display: none;
    }

    /* A narrow bar has room for the name, not for the place too. */
    @container folium (max-width: 899.98px) {
        .place {
            display: none;
        }
    }

    @container screen-bar (max-width: 699.98px) {
        .place {
            display: none;
        }
    }

    /* Narrower still, the link to the notes is only its sign, and every button stays whole. */
    @container screen-bar (max-width: 519.98px) {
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

    @container folium (max-width: 559.98px) {
        /* The buttons reach past the edge, so that their glyphs stand on it. */
        .bar {
            --round-size: var(--size-48);
            gap: 0;
            min-height: var(--height-bar-phone);
            padding: 0 calc(var(--inset-phone) + (var(--size-22) - var(--size-48)) / 2);
        }

        .bar :global(button.round) {
            --glyph-size: var(--size-22);
        }

        .back {
            display: flex;
        }

        h2 {
            max-width: 100%;
            font-size: var(--type-17);
            line-height: var(--leading-24);
        }

        /* The box runs from the right, so the cut and its dots are at the left. */
        .folders {
            display: block;
            max-width: 100%;
            overflow: hidden;
            color: var(--color-quiet);
            font-size: var(--type-12);
            line-height: var(--leading-18);
            white-space: nowrap;
            text-overflow: ellipsis;
            direction: rtl;
        }

        .folders bdi {
            direction: ltr;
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
