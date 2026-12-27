<script lang="ts">
    import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { ShellContext } from "../shell/ShellContext";
    import { TabLook } from "../shell/TabLook";
    import type { TabTarget } from "../shell/TabTarget";
    import { PhoneContext } from "./PhoneContext";
    import { PhoneMenus } from "./PhoneMenus";

    interface Props {
        target: TabTarget;
        // The text of a note has moved up under this bar.
        scrolled?: boolean;
    }
    let { target, scrolled = false }: Props = $props();

    const services = ShellContext.use();
    const phone = PhoneContext.find()!;
    const menus = new PhoneMenus(services);
    const { looks } = services.looks;
    const { trees } = services.tree;
    const graphs = NoteGraphRequests.shared.open;

    const note = $derived(target.kind === "note");
    // The artifacts have their own heading, and a page of one has the bar of its screen.
    const bare = $derived(target.kind === "artifact");
    const cover = $derived(note ? $looks[target.repoId]?.coverOf(target.path ?? "") : null);
    // The buttons lie on the picture until the text comes under them.
    const pictured = $derived(!!cover && !!$trees[target.repoId]?.paths.has(cover));
    // The graph of the note lies over the picture, and has its own tools at the top.
    const graphed = $derived($graphs.has(NoteGraphRequests.key(target.repoId, target.path ?? "")));
    const over = $derived(pictured && !scrolled && !graphed);
    const title = $derived.by(() => {
        if (target.kind === "note") return scrolled ? TabLook.name(target.path ?? "") : "";
        if (target.kind === "image") return TabLook.name(target.path ?? "");
        if (target.kind === "sync") return "Sync";
        if (target.kind === "history") return "Sync history";
        return target.kind === "repos" ? "Repos" : "";
    });
    const main = $derived(target.kind === "library" || target.kind === "graph");

    function more(event: MouseEvent): void {
        const path = target.path ?? "";
        const entry = {
            path,
            name: path.slice(path.lastIndexOf("/") + 1),
            kind: note ? ("Note" as const) : ("Image" as const),
            modified_ms: 0,
            note_count: 0,
            ignored: false,
        };
        // "Move to" reads the folders of the repo.
        void services.tree.load(target.repoId);
        services.overlays.contextMenu.open(
            event,
            TabLook.name(path),
            menus.entry(target.repoId, entry),
            { detail: TabLook.folders(path), kind: note ? "note" : "image" },
        );
    }
</script>

{#snippet round(label: string, glyph: "back" | "info" | "more", onclick: (e: MouseEvent) => void)}
    <RoundButton
        kind={over ? "raised" : "plain"}
        aria-label={label}
        aria-haspopup={glyph === "more" ? "menu" : undefined}
        {onclick}
    >
        {#snippet icon()}<Glyph name={glyph} color="currentColor" />{/snippet}
    </RoundButton>
{/snippet}

{#snippet back()}
    {@render round("Back", "back", () => void phone.back())}
{/snippet}

{#snippet end()}
    {#if main}
        <RoundButton aria-label="Search" onclick={() => services.search()} />
    {:else if note || target.kind === "image"}
        {#if note}
            {@render round("Note details", "info", () =>
                phone.showRelations(target.repoId, target.path ?? ""),
            )}
        {/if}
        {@render round("More", "more", more)}
    {/if}
{/snippet}

{#if !bare}
    <div class={["bar", { over }]}>
        {#if main}
            <PhoneTop kind="home" title={target.kind === "graph" ? "Graph" : "Artifacts"} {end} />
        {:else}
            <PhoneTop {title} {back} {end} />
        {/if}
    </div>
{/if}

<style>
    .bar {
        display: flex;
        flex: none;
        padding: 0 var(--size-18);
        background: var(--color-surface);
    }

    /* The note starts under the bar, and its picture shows through. */
    .over {
        position: relative;
        z-index: 1;
        margin-bottom: calc(-1 * var(--size-52));
        background: transparent;
    }
</style>
