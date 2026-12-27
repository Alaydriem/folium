<script lang="ts">
    import { onDestroy, onMount, untrack } from "svelte";
    import type { Link } from "../../js/bindings";
    import { GraphCanvas } from "../../js/app/graph/GraphCanvas";
    import type { Insets } from "../../js/app/graph/Insets";
    import { GraphView } from "../../js/app/graph/GraphView";
    import type { GraphManager } from "../../js/app/graph/GraphManager";
    import { LinkByName } from "../../js/app/graph/LinkByName";
    import type { SceneNode } from "../../js/app/graph/SceneNode";
    import type { Steps } from "../../js/app/graph/Steps";
    import type { MenuEntry } from "../../js/app/overlay/MenuEntry";
    import type { Overlays } from "../../js/app/overlay/Overlays";
    import Chip from "../look/parts/Chip.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import GraphField from "../look/panels/GraphField.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { PhoneLinks } from "../phone/PhoneLinks";
    import GraphLegend from "./GraphLegend.svelte";
    import GraphLinkCard from "./GraphLinkCard.svelte";
    import GraphList from "./GraphList.svelte";
    import GraphNoteCard from "./GraphNoteCard.svelte";
    import GraphPath from "./GraphPath.svelte";

    interface Props {
        manager: GraphManager;
        overlays: Overlays;
        // The note in the middle. Without it, the whole repo shows.
        path?: string;
        active?: boolean;
        // The name of the repo, for the path of the map.
        name?: string;
        // Shows the folder colors and the notes with no links. For the graph of the whole repo.
        legend?: boolean;
        onopen: (path: string) => void;
        // Shows one note with the notes near it.
        onfocus?: (path: string) => void;
        // Shows a close button. For the graph beside a note.
        onclose?: () => void;
        // Opens the note of a link at the place where it is written.
        online?: (link: Link) => void;
        // A folder that the map is asked to show.
        goto?: { folder: string } | null;
        // Called when the map shows that folder.
        onshown?: () => void;
    }
    let {
        manager,
        overlays,
        path,
        active = true,
        name = "All folders",
        legend = false,
        onopen,
        onfocus,
        onclose,
        online,
        goto = null,
        onshown,
    }: Props = $props();

    const phone = PhoneContext.find();
    const links = new LinkByName(
        untrack(() => manager),
        untrack(() => overlays),
    );
    // The note that was found, or that a tap chose. A card shows it before it opens.
    let chosen = $state<string | null>(null);
    let excerpt = $state("");
    const view = new GraphView(
        untrack(() => manager),
        untrack(() => (path ? "all" : "map")),
    );
    const choices: [Steps, string][] = [
        ["map", "Map"],
        ["all", "All notes"],
        [1, "1 step"],
        [2, "2 steps"],
    ];
    let element: HTMLCanvasElement;
    let bar: HTMLDivElement;
    let side: HTMLDivElement;
    let foot = $state<HTMLDivElement>();
    let canvas: GraphCanvas | null = null;
    let steps = $state<Steps>(untrack(() => (path ? 1 : "map")));
    // The folder that the map shows, and its open island. `exact` keeps a folder that the map
    // skips on the way down.
    let exact = $state(false);
    let level = $state("");
    let open = $state<string | null>(null);
    let picked = $state<{ a: string; b: string } | null>(null);
    let finding = $state(false);
    let query = $state("");

    let scene = $derived(manager.scene);
    let shown = $derived.by(() => {
        void $scene;
        if (steps !== "map") {
            view.focus(path || chosen, steps);
            return { nodes: view.nodes, lines: view.lines, map: null };
        }
        const map = view.showMap(chosen, level, open, exact);
        return { nodes: map.nodes, lines: map.lines, map };
    });
    // The notes that can be found, and all their links. The map also has notes in closed islands.
    let known = $derived(shown.map ? manager.everything() : shown);
    let crumbs = $derived(shown.map ? manager.crumbs(shown.map.level, name) : []);
    // The nearest folder above that the map can show.
    let above = $derived(crumbs.slice(0, -1).findLast((crumb) => crumb.shows) ?? null);
    let failed = $derived(manager.failed);
    let loaded = $derived(manager.loaded);
    let counts = $derived.by(() => {
        void $scene;
        const { notes, links } = shown.map ?? manager.summary();
        const say = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;
        return `${say(notes, "note")}, ${say(links, "link")}`;
    });
    let line = $derived(
        shown.lines.find((one) => one.a === picked?.a && one.b === picked?.b) ?? null,
    );
    let matches = $derived(query.trim() ? find(query).slice(0, 8) : []);
    let chosenNode = $derived(known.nodes.find((node) => node.path === chosen) ?? null);
    // The notes whose links lead to the chosen one.
    let from = $derived.by(() => {
        const paths = new Set(
            known.lines
                .flatMap((one) => one.links)
                .filter((one) => one.to_path === chosen)
                .map((one) => one.from_path),
        );
        return known.nodes.filter((node) => paths.has(node.path));
    });

    $effect(() => {
        const of = chosen;
        excerpt = "";
        if (of) {
            void manager.excerpt(of).then((words) => {
                if (of === chosen) excerpt = words;
            });
        }
    });

    // The way back of a phone closes the card of a note first.
    $effect(() => {
        if (path || !active) return;
        if (chosen) return phone?.over(unchoose);
        const back = above;
        if (back) return phone?.over(() => go(back.folder, true));
    });

    $effect(() => {
        const asked = goto;
        if (!asked || !active || !$loaded) return;
        untrack(() => {
            showFolder(asked.folder);
            onshown?.();
        });
    });

    // The level that shows stays, also when a sync changes which folders the map skips.
    $effect(() => {
        const map = shown.map;
        if (!map || !$loaded || map.nodes.length === 0) return;
        level = map.level;
        exact = true;
    });

    // What the chips, the card and the legend take from the picture.
    function insets(): Insets {
        const [width, height] = [element.clientWidth, element.clientHeight];
        const taken = {
            top: bar.offsetTop + bar.offsetHeight,
            right: 0,
            bottom: foot ? height - foot.offsetTop : 0,
            left: 0,
        };
        const card = side.firstElementChild as HTMLElement | null;
        if (!card) return taken;
        // A card beside the graph takes a side of it, and a card at the foot takes the foot.
        if (card.offsetWidth < width * 0.6) taken.right = width - side.offsetLeft;
        else taken.bottom = height - side.offsetTop - card.offsetTop;
        return taken;
    }

    function find(text: string) {
        const wanted = text.trim().toLocaleLowerCase();
        return known.nodes.filter((node) => node.title.toLocaleLowerCase().includes(wanted));
    }

    function title(of: string): string {
        const node = view.node(of) ?? known.nodes.find((one) => one.path === of);
        return node?.title ?? of;
    }

    function show(of: string): void {
        finding = false;
        query = "";
        picked = null;
        if (!path) chosen = of;
        if (steps === "map") reveal(of);
        // The picture knows the place of the note only when it shows it.
        void shown;
        canvas?.show(of);
    }

    // Takes the map to the level and the island that show a note.
    function reveal(of: string): void {
        ({ level, open, exact } = manager.where(of) ?? { level, open: null, exact });
    }

    function showFolder(folder: string): void {
        steps = "map";
        finding = false;
        chosen = null;
        ({ level, open, exact } = manager.mapPlace(folder));
        unpick();
        canvas?.refit();
    }

    function unchoose(): void {
        chosen = null;
        if (steps === "map") return;
        steps = "all";
        canvas?.refit();
    }

    // Shows the folders in a folder.
    function go(folder: string, kept = false): void {
        level = folder;
        exact = kept;
        open = null;
        chosen = null;
        unpick();
        canvas?.refit();
    }

    function enter(island: string): void {
        go(island.slice(0, -1));
    }

    // Goes inside a folder with folders in it, and else opens or closes its island. A click on
    // an open one first gives up what is chosen in it.
    function toggle(island: string): void {
        if (open === island && (chosen || picked)) {
            unchoose();
            unpick();
            return;
        }
        if (open !== island && view.node(island)?.island?.deep) return enter(island);
        showIsland(open === island ? null : island);
    }

    function showIsland(island: string | null): void {
        open = island;
        chosen = null;
        unpick();
        canvas?.refit();
    }

    function press(of: string): void {
        if (view.node(of)?.island) toggle(of);
        else onopen(of);
    }

    function unpick(): void {
        picked = null;
        canvas?.unpick();
    }

    function choose(next: Steps): void {
        steps = next;
        canvas?.refit();
        const near = next === 1 || next === 2;
        if (near && !path && !chosen) overlays.toast.show("Now click a note");
        // The map opens where the chosen note is.
        if (next === "map" && chosen) reveal(chosen);
    }

    async function link(from: string, to: string): Promise<void> {
        const yes = await overlays.confirm.ask({
            title: "Link to another note",
            body: `Add a link to ${title(to)} at the end of ${title(from)}?`,
            action: "Add link",
        });
        if (yes) await links.add(from, to);
    }

    function askLink(from: string): Promise<void> {
        return links.ask(from, manager.everything().nodes);
    }

    function menu(event: MouseEvent | KeyboardEvent, of: string): void {
        const node = view.node(of);
        if (!node) return;
        if (node.island) return islandMenu(event, node);
        const entries: MenuEntry[] = [{ label: "Open", icon: "note", pick: () => onopen(of) }];
        if (onfocus && of !== path) {
            entries.push({ label: "Focus on this note", icon: "graph", pick: () => onfocus(of) });
        }
        entries.push({
            label: "Link to another note",
            icon: "link",
            pick: () => void askLink(of),
        });
        if (steps !== "map" && manager.placed().has(of)) {
            entries.push({
                label: "Let it move again",
                icon: "pin",
                pick: () => void view.release(of),
            });
        }
        if (node.folder) {
            entries.push({
                label: `Leave out ${node.folder}`,
                icon: "eye-off",
                pick: () => void manager.leaveOut(node.folder),
            });
        }
        overlays.contextMenu.open(event, node.title, entries, { kind: "note" });
    }

    function islandMenu(event: MouseEvent | KeyboardEvent, node: SceneNode): void {
        const entries: MenuEntry[] = [
            { label: "Go inside", icon: "folder", pick: () => enter(node.path) },
        ];
        if (node.island?.deep && !node.island.open) {
            entries.push({
                label: "Show all notes in here",
                icon: "graph",
                pick: () => showIsland(node.path),
            });
        }
        entries.push({
            label: "Leave out of the graph",
            icon: "eye-off",
            pick: () => void manager.leaveOut(node.folder),
        });
        overlays.contextMenu.open(event, node.title, entries, { kind: "folder" });
    }

    function tidy(): void {
        view.tidy();
        canvas?.refit();
    }

    onMount(() => {
        canvas = new GraphCanvas(element, view, {
            open: (of) => {
                if (path) return onopen(of);
                if (view.node(of)?.island) return toggle(of);
                if (phone?.narrow) {
                    chosen = of;
                    canvas?.show(of);
                    return;
                }
                // A second click, and so a double click, opens the note.
                if (chosen === of) return onopen(of);
                chosen = of;
                picked = null;
                // The picture stays under the pointer, but the notes near one note fill it.
                if (steps === "all" || steps === "map") canvas?.stay();
                else canvas?.refit();
            },
            pick: (next) => (picked = next),
            menu,
            link: (from, to) => void link(from, to),
            ask: (from) => void askLink(from),
        });
        canvas.insets = insets;
    });

    // A card that comes or goes changes the room of the picture.
    $effect(() => {
        void [line, chosenNode, excerpt];
        canvas?.draw();
    });

    $effect(() => canvas?.setActive(active));

    $effect(() => {
        void shown;
        canvas?.draw();
    });

    onDestroy(() => {
        canvas?.destroy();
        view.destroy();
    });
</script>

{#snippet stepChips()}
    <div class="steps" role="group" aria-label="Steps">
        {#each path ? choices.slice(1) : choices as [value, label] (label)}
            <Chip {label} selected={steps === value} onclick={() => choose(value)} />
        {/each}
    </div>
{/snippet}

<div class="pane">
    <GraphField>
        <canvas bind:this={element} aria-hidden="true"></canvas>
    </GraphField>

    <div class="bar" bind:this={bar}>
        {#if path}
            <span class="heading">{Math.max(0, shown.nodes.length - 1)} linked notes</span>
            <span class="gap"></span>
            {@render stepChips()}
            {#if onclose}
                <RoundButton aria-label="Close the graph" onclick={onclose}>
                    {#snippet icon()}<Glyph name="close" />{/snippet}
                </RoundButton>
            {/if}
        {:else}
            {@render stepChips()}
            <span class="tools">
                <PillButton label="Find a note" kind="quiet" onclick={() => (finding = !finding)}>
                    {#snippet icon()}<Glyph name="search" />{/snippet}
                </PillButton>
                <PillButton label="Tidy layout" kind="quiet" onclick={tidy}>
                    {#snippet icon()}<Glyph name="sync" />{/snippet}
                </PillButton>
            </span>
            <span class="counts">{counts}</span>
            {#if crumbs.length > 1 || open}
                <span class="break"></span>
                <GraphPath
                    {crumbs}
                    open={shown.map?.open ? title(shown.map.open) : null}
                    onlevel={(folder) => go(folder, true)}
                    onenter={() => open && enter(open)}
                />
            {/if}
        {/if}
    </div>

    {#if finding}
        <div class="find">
            <!-- svelte-ignore a11y_autofocus -->
            <input
                type="search"
                aria-label="Find a note"
                autofocus
                bind:value={query}
                onkeydown={(event) => {
                    if (event.key === "Escape") finding = false;
                    if (event.key === "Enter" && matches[0]) show(matches[0].path);
                }}
            />
            {#each matches as node (node.path)}
                <button type="button" class="match" onclick={() => show(node.path)}>
                    {node.title}
                </button>
            {/each}
        </div>
    {/if}

    <div class="side" bind:this={side}>
        {#if $failed}
            <div class="notice" role="alert">
                <span>The graph did not load.</span>
                <PillButton label="Try again" kind="quiet" onclick={() => void manager.load()} />
            </div>
        {/if}

        {#if manager.damagedCopy()}
            <p class="notice" role="status">
                The graph layout file was damaged. A copy is at {manager.damagedCopy()}.
            </p>
        {/if}

        {#if line}
            <GraphLinkCard {line} {title} {onopen} {online} onclose={unpick} />
        {:else if chosenNode && !path}
            <GraphNoteCard
                title={chosenNode.title}
                {excerpt}
                near={PhoneLinks.label(chosenNode.path, known.lines)}
                {from}
                onopen={() => onopen(chosenNode!.path)}
                onpick={show}
                onclose={unchoose}
            />
        {/if}
    </div>

    {#if legend}
        <div class="foot" bind:this={foot}>
            <GraphLegend {manager} contextMenu={overlays.contextMenu} map={steps === "map"} />
        </div>
    {/if}

    <GraphList nodes={shown.nodes} lines={shown.lines} onopen={press} onmenu={menu} />
</div>

<style>
    .pane {
        position: relative;
        display: flex;
        flex-direction: column;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: var(--color-surface);
    }

    canvas {
        display: block;
        width: 100%;
        height: 100%;
        touch-action: none;
    }

    .bar {
        position: absolute;
        top: var(--size-20);
        right: var(--size-20);
        left: var(--size-20);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-6) var(--size-14);
        pointer-events: none;
    }

    .bar > :global(*) {
        pointer-events: auto;
    }

    .steps,
    .tools {
        display: flex;
        gap: var(--size-6);
    }

    .gap {
        flex: 1;
    }

    /* The path of the map has its own row. */
    .break {
        flex-basis: 100%;
    }

    .counts {
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .heading {
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-22);
    }

    .find {
        position: absolute;
        top: var(--size-66);
        left: var(--size-20);
        display: flex;
        flex-direction: column;
        width: var(--width-pop);
        padding: var(--size-7);
        border-radius: var(--radius-card);
        background: var(--color-lift);
        box-shadow: var(--shadow-pop);
    }

    input {
        height: var(--size-38);
        padding: 0 var(--size-14);
        border-radius: var(--radius-round);
        background: var(--color-hair);
        color: var(--color-ink);
        font-size: var(--type-13);
    }

    .match {
        height: var(--size-34);
        padding: 0 var(--size-11);
        border-radius: var(--radius-menu);
        color: var(--color-ink);
        font-size: var(--type-13);
    }

    .match:hover {
        background: var(--color-hair);
    }

    /* The card and the notices, at the right edge above the legend. */
    .side {
        position: absolute;
        top: var(--size-20);
        right: var(--size-20);
        bottom: var(--size-66);
        display: flex;
        flex-direction: column;
        gap: var(--size-10);
        width: var(--width-relations);
        max-width: calc(100% - 2 * var(--size-20));
        pointer-events: none;
    }

    .side > :global(*) {
        pointer-events: auto;
    }

    .notice {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-10);
        margin: 0;
        color: var(--color-sun);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .foot {
        position: absolute;
        right: var(--size-24);
        bottom: var(--size-16);
        left: var(--size-24);
        pointer-events: none;
    }

    .foot :global(button),
    .foot :global(.unlinked) {
        pointer-events: auto;
    }

    /* The card of a narrow window goes under the bar, which keeps its buttons in reach. */
    @container folium (max-width: 899.98px) {
        .side {
            top: var(--size-66);
        }
    }

    /* A phone searches from the header, and its card sits at the foot. */
    @container folium (max-width: 559.98px) {
        .tools,
        .counts {
            display: none;
        }

        /* Beside a note, the close button stays on the line of the heading. */
        .gap ~ .steps {
            order: 1;
            width: 100%;
        }

        .side {
            top: auto;
            right: var(--size-14);
            bottom: calc(var(--size-130) + var(--size-10));
            left: var(--size-14);
            width: auto;
            max-width: none;
        }

        .foot {
            right: var(--size-14);
            left: var(--size-14);
        }
    }
</style>
