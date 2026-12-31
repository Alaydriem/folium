<script lang="ts">
    import { onDestroy, onMount, untrack, type Snippet } from "svelte";
    import { readable } from "svelte/store";
    import type { Link } from "../../js/bindings";
    import { GraphCanvas } from "../../js/app/graph/GraphCanvas";
    import type { Insets } from "../../js/app/graph/Insets";
    import { GraphView } from "../../js/app/graph/GraphView";
    import { LayoutResets } from "../../js/app/graph/LayoutResets";
    import type { GraphManager } from "../../js/app/graph/GraphManager";
    import type { PictureSource } from "../../js/app/graph/PictureSource";
    import type { PictureView } from "../../js/app/graph/PictureView";
    import { LinkByName } from "../../js/app/graph/LinkByName";
    import type { SceneNode } from "../../js/app/graph/SceneNode";
    import type { Steps } from "../../js/app/graph/Steps";
    import type { MenuEntry } from "../../js/app/overlay/MenuEntry";
    import type { Overlays } from "../../js/app/overlay/Overlays";
    import { Toast, type ToastAction } from "../../js/app/overlay/Toast";
    import Chip from "../look/parts/Chip.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import GraphField from "../look/panels/GraphField.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import GraphLegend from "./GraphLegend.svelte";
    import GraphLinkPicker from "./GraphLinkPicker.svelte";
    import GraphLinkCard from "./GraphLinkCard.svelte";
    import GraphList from "./GraphList.svelte";
    import GraphNoteCard from "./GraphNoteCard.svelte";
    import GraphPath from "./GraphPath.svelte";

    interface Props {
        manager: PictureSource;
        overlays: Overlays;
        // The note in the middle. Without it, the whole repo shows.
        path?: string;
        active?: boolean;
        shown?: boolean;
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
        // Makes the picture of several notebooks. Without it, the picture of one.
        makeView?: () => PictureView;
        // The notebook whose circle is drawn around its notes.
        framed?: string;
        // The name of a notebook, at the top of its circle.
        head?: Snippet<[string, number]>;
        // What stands before the steps, and at the right end of the bar.
        lead?: Snippet;
        trail?: Snippet;
        // Stands at the right while no card does.
        aside?: Snippet;
        // Shows the notebook of a note or folder alone, at that place.
        onnotebook?: (path: string, choose?: boolean) => void;
        // Where the way back of a phone leads from the top of the map.
        onleave?: () => void;
        // A note, or a folder of the map with a slash at its end, to go to at the start.
        start?: string | null;
        // False when the map only goes to where the note of the start is.
        chooseStart?: boolean;
        // Called when the picture went there, so that a later one does not.
        onstarted?: () => void;
    }
    let {
        manager,
        overlays,
        path,
        active = true,
        shown: onScreen = true,
        name = "All folders",
        legend = false,
        onopen,
        onfocus,
        onclose,
        online,
        goto = null,
        onshown,
        makeView,
        framed,
        head,
        lead,
        trail,
        aside,
        onnotebook,
        onleave,
        start = null,
        chooseStart = true,
        onstarted,
    }: Props = $props();

    const phone = PhoneContext.find();
    // For what the page shows, which must follow a change of the width.
    const small = phone?.small ?? readable(false);
    const links = new LinkByName(
        untrack(() => manager),
        untrack(() => overlays),
    );
    // The note that was found, or that a tap chose. A card shows it before it opens.
    let chosen = $state<string | null>(null);
    let excerpt = $state("");
    const view: PictureView = untrack(() => {
        if (makeView) return makeView();
        const one = new GraphView(manager as GraphManager, path ? "all" : "map");
        one.framed = framed ?? null;
        return one;
    });
    // Where the top of each notebook circle is on the screen.
    let heads = $state<{ id: string; x: number; y: number; width: number }[]>([]);
    let started = false;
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
    // The level that the pane was opened at from all notebooks. Null after a move out of it.
    let entry = $state<string | null>(null);
    let open = $state<string | null>(null);
    let picked = $state<{ a: string; b: string } | null>(null);
    let finding = $state(false);
    let query = $state("");
    const finder = untrack(() => manager.finder());
    const found = finder.keys;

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
    // The best 8 of the notes that are in the picture, in the order of the search.
    let matches = $derived.by(() => {
        if (!$found) return [];
        const nodes = new Map(known.nodes.map((node) => [node.path, node]));
        return [...$found].flatMap((key) => nodes.get(manager.nodeOf(key)) ?? []).slice(0, 8);
    });
    $effect(() => {
        const words = query;
        untrack(() => void finder.ask(words));
    });
    // A change of the notes can change what the words find.
    $effect(() => {
        void $scene;
        untrack(() => void finder.again());
    });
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

    // The way back of a phone closes the card of a note first, then goes up the map, then
    // leaves. From the level that the pane was opened at it leaves at once, so that one tap in
    // is one Back. It is one entry, so that no order of two can change that.
    $effect(() => {
        if (path || !active) return;
        if (chosen) return phone?.over(unchoose);
        const leave = onleave;
        if (leave && level === entry) return phone?.over(leave);
        const back = above;
        if (back) return phone?.over(() => go(back.folder, true));
        if (leave) return phone?.over(leave);
    });

    $effect(() => {
        const asked = goto;
        if (!asked || !active || !$loaded) return;
        untrack(() => {
            showFolder(asked.folder);
            onshown?.();
        });
    });

    $effect(() => {
        const at = start;
        if (!at || started || !$loaded) return;
        started = true;
        untrack(() => {
            if (at.endsWith("/")) {
                go(at.slice(0, -1));
                // The map can skip down to a folder below the one that was asked for. That folder
                // is the level at once, so that the step down to it is no move out of it.
                const to = shown.map?.level ?? null;
                if (to !== null) [level, exact, entry] = [to, true, to];
            } else if (chooseStart) show(at);
            else reveal(at, false);
            onstarted?.();
        });
    });

    // Each move out of the folder of the entry ends what Back keeps of it, whatever made it.
    $effect(() => {
        if (entry !== null && level !== entry && !level.startsWith(`${entry}/`)) entry = null;
    });

    // A sync or a leave-out can take the chosen note away.
    $effect(() => {
        void $scene;
        const of = chosen;
        if (!of || !$loaded) return;
        untrack(() => {
            if (!manager.everything().nodes.some((node) => node.path === of)) lose();
        });
    });

    // The circle of the notebook comes and goes with the others, and the picture stays.
    $effect(() => {
        const id = framed ?? null;
        if (makeView || (view as GraphView).framed === id) return;
        (view as GraphView).framed = id;
        canvas?.refit();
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

    // Opens the first hit of the typed words, which the list may not have yet. Words that
    // change and a field that closes meanwhile end it.
    async function openFirst(field: HTMLInputElement): Promise<void> {
        const words = query;
        if (!finder.holds(words)) await finder.ask(words);
        if (words !== query || !field.isConnected || !finder.holds(words)) return;
        if (matches[0]) show(matches[0].path);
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
        if (steps === "map") reveal(of, true);
        // The picture knows the place of the note only when it shows it.
        void shown;
        canvas?.show(of);
    }

    // Takes the map to the level and the island that show a note.
    function reveal(of: string, mark: boolean): void {
        const place = manager.where(of);
        // A note that is deep in a notebook is shown in that notebook alone.
        if (onnotebook && place && place.level !== "") return onnotebook(of, mark);
        ({ level, open, exact } = place ?? { level, open: null, exact });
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
        const was = chosen;
        chosen = null;
        if (steps !== "map") move("all", was);
    }

    // The chosen note is gone, so the picture has no place to hold on to and stays.
    function lose(): void {
        chosen = null;
        canvas?.stay();
        if (steps !== "map") move("all", null);
    }

    // A change between all notes and the steps. The picture stays, with the note `at` at its
    // place on the screen.
    function move(next: Steps, at: string | null): void {
        const change = () => {
            steps = next;
            // The notes of the new picture are placed when it is read.
            void shown;
        };
        if (!canvas) return change();
        if (!at) {
            canvas.stay();
            return change();
        }
        canvas.keepAt(at, () => {
            change();
            if (next === 1 || next === 2) canvas!.camera.readable();
        });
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
        if (onnotebook) return onnotebook(island);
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

    // True for a note whose choice shows a line. The steps bring all lines of a note with them;
    // the map and all notes show only what they have now.
    function linked(of: string): boolean {
        const lines = steps === 1 || steps === 2 ? manager.everything().lines : view.lines;
        return lines.some((one) => one.a === of || one.b === of);
    }

    // On a phone one tap goes inside a folder. A tap on the picture first chooses a note with
    // links, and the next one opens it. The list for the keyboard opens at once. True when the
    // note was only chosen.
    function press(of: string, onPicture = false): boolean {
        if (view.node(of)?.island) {
            if (phone?.narrow) enter(of);
            else toggle(of);
        } else if (!onPicture || path || chosen === of || !linked(of)) {
            onopen(of);
        } else {
            chosen = of;
            unpick();
            // The picture stays under the pointer, but the notes near one note fill it.
            if (steps === 1 || steps === 2) canvas?.refit();
            else canvas?.stay();
            return true;
        }
        return false;
    }

    // A folder color on the picture can let a finger through, so that two fingers can zoom
    // over it. A tap that hits nothing on the picture is then a tap on the color under it.
    let tapped: HTMLElement | null = null;

    function findColor({ clientX, clientY }: PointerEvent): void {
        const colors = element
            .closest(".pane")!
            .querySelectorAll<HTMLElement>(".head :not(.crowded) > button");
        tapped =
            [...colors].find((one) => {
                const { left, right, top, bottom } = one.getBoundingClientRect();
                return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom;
            }) ?? null;
    }

    // The menu opens after the click of the tap, which would close it at once.
    function pickColor({ clientX, clientY }: MouseEvent): void {
        const color = tapped;
        tapped = null;
        const click = new MouseEvent("click", { bubbles: true, clientX, clientY });
        if (color) setTimeout(() => color.dispatchEvent(click));
    }

    // A tap that hit no note, island or line. On a phone, with no card to close, it gives up
    // the chosen note of the map or all notes.
    function bare(event: PointerEvent): void {
        findColor(event);
        if (tapped || !phone?.narrow || (steps !== "map" && steps !== "all")) return;
        chosen = null;
        canvas?.stay();
    }

    function unpick(): void {
        picked = null;
        canvas?.unpick();
    }

    function choose(next: Steps): void {
        // Beside a note, its ring must show whole at each number of steps.
        const fit = !!path || next === "map" || steps === "map" || next === steps;
        if (fit) {
            steps = next;
            canvas?.refit();
        } else move(next, chosen);
        // The map opens where the chosen note is, with nothing chosen.
        if (next === "map" && chosen) {
            const at = chosen;
            chosen = null;
            reveal(at, false);
        }
    }

    async function link(from: string, to: string): Promise<void> {
        if (!links.allowed(from, to)) return;
        const yes = await overlays.confirm.ask({
            title: "Link to another note",
            body: `Add a link to ${title(to)} at the end of ${title(from)}?`,
            action: "Add link",
        });
        if (yes) await links.add(from, to);
    }

    // The note that the picker adds a link to, while it is open.
    let linking = $state<string | null>(null);
    $effect(() => {
        if (!active) linking = null;
    });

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
            pick: () => (linking = of),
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
                pick: () => void manager.leaveOut(node.folder, of),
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
            pick: () => void manager.leaveOut(node.folder, node.path),
        });
        overlays.contextMenu.open(event, node.title, entries, { kind: "folder" });
    }

    // The Undo that the toast of a reset still holds, and since when.
    let undoing: { action: ToastAction; since: number } | null = null;

    // No question first: Undo gives the places back.
    function reset(): void {
        const taken = view.reset();
        canvas?.refit();
        const undo = () => {
            undoing = null;
            view.restore(taken);
            canvas?.refit();
        };
        // A press that takes nothing must not end the chance to undo the one before it.
        const stands = undoing && Date.now() - undoing.since < Toast.ACTION_DURATION;
        const action = taken.length
            ? { label: "Undo", run: undo }
            : stands
              ? undoing!.action
              : undefined;
        undoing = action ? { action, since: Date.now() } : null;
        overlays.toast.show("Layout reset", action);
    }

    $effect(() => {
        if (!path && active) return LayoutResets.shared.offer(reset);
    });

    onMount(() => {
        canvas = new GraphCanvas(element, view, {
            open: (of) => press(of, true),
            pick: (next) => (picked = next),
            menu,
            link: (from, to) => void link(from, to),
            ask: (from) => (linking = from),
            bare,
        });
        // A long press sends no click, so what it left is dropped by the next finger.
        element.addEventListener("pointerdown", () => (tapped = null));
        element.addEventListener("click", pickColor);
        canvas.insets = insets;
        canvas.apart = () => !!phone?.narrow;
        canvas.painted = () => {
            const camera = canvas!.camera;
            const next = (view.grounds ?? []).map(({ id, center, radius }) => ({
                id,
                ...camera.toScreen({ x: center.x, y: center.y - radius }),
                width: 2 * radius * camera.scale,
            }));
            const same = (at: number) =>
                next[at].id === heads[at].id &&
                next[at].x === heads[at].x &&
                next[at].y === heads[at].y &&
                next[at].width === heads[at].width;
            if (next.length !== heads.length || !next.every((_, at) => same(at))) heads = next;
        };
    });

    // A card that comes or goes changes the room of the picture.
    $effect(() => {
        void [line, chosenNode, excerpt];
        canvas?.draw();
    });

    $effect(() => canvas?.setActive(onScreen));

    $effect(() => {
        void shown;
        canvas?.draw();
    });

    onDestroy(() => {
        canvas?.destroy();
        finder.cleanup();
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

    {#if head}
        {#each heads as one (one.id)}
            <div class="head" style:left="{one.x}px" style:top="{one.y}px">
                <!-- The circles of the map show the folder colors and their names themselves. -->
                {@render head(one.id, steps === "map" ? 0 : one.width)}
            </div>
        {/each}
    {/if}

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
            {@render lead?.()}
            {@render stepChips()}
            <span class="tools">
                <PillButton label="Find a note" kind="quiet" onclick={() => (finding = !finding)}>
                    {#snippet icon()}<Glyph name="search" />{/snippet}
                </PillButton>
                <PillButton label="Reset layout" kind="quiet" onclick={reset}>
                    {#snippet icon()}<Glyph name="sync" />{/snippet}
                </PillButton>
            </span>
            <span class="counts">{counts}</span>
            {#if trail}<span class="trail">{@render trail()}</span>{/if}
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
                    if (event.key === "Enter") void openFirst(event.currentTarget);
                }}
            />
            {#each matches as node (node.path)}
                <button type="button" class="match" onclick={() => show(node.path)}>
                    {node.title}
                    {#if manager.notebookOf(node.path)}
                        <span class="from">{manager.notebookOf(node.path)}</span>
                    {/if}
                </button>
            {/each}
        </div>
    {/if}

    <div class={["side", { low: !!trail }]} bind:this={side}>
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
        {:else if chosenNode && !path && !$small}
            <GraphNoteCard
                title={chosenNode.title}
                {excerpt}
                {from}
                onopen={() => onopen(chosenNode!.path)}
                onpick={show}
                onclose={unchoose}
            />
        {:else}
            {@render aside?.()}
        {/if}
    </div>

    {#if legend}
        <div class="foot" bind:this={foot}>
            <GraphLegend
                {manager}
                contextMenu={overlays.contextMenu}
                map={steps === "map"}
                colors={!head}
            />
        </div>
    {/if}

    <GraphList nodes={shown.nodes} lines={shown.lines} onopen={press} onmenu={menu} />
</div>

{#if linking}
    <GraphLinkPicker
        {manager}
        {links}
        from={linking}
        shows={(note) => shown.nodes.some((node) => node.path === note)}
        onclose={() => (linking = null)}
    />
{/if}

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

    .trail {
        display: flex;
        align-items: center;
        gap: var(--size-10);
        min-width: 0;
        margin-left: auto;
    }

    .low {
        top: var(--size-66);
    }

    .head {
        position: absolute;
        padding-top: var(--size-12);
        transform: translateX(-50%);
        pointer-events: none;
    }

    .from {
        color: var(--color-quiet);
    }

    /* A phone searches from the header, and its card sits at the foot. */
    @container folium (max-width: 559.98px) {
        .tools,
        .counts {
            display: none;
        }

        .bar,
        .find {
            left: var(--inset-phone);
        }

        .bar {
            right: var(--inset-phone);
        }

        /* Beside a note, the close button stays on the line of the heading. */
        .gap ~ .steps {
            order: 1;
            width: 100%;
        }

        .side {
            top: auto;
            right: var(--inset-phone);
            bottom: calc(var(--size-130) + var(--size-10));
            left: var(--inset-phone);
            width: auto;
            max-width: none;
        }

        .foot {
            right: var(--inset-phone);
            left: var(--inset-phone);
        }
    }
</style>
