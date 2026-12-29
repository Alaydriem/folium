<script lang="ts">
    import { onDestroy, onMount, untrack } from "svelte";
    import { GraphCanvas } from "../../js/app/graph/GraphCanvas";
    import { GraphManager } from "../../js/app/graph/GraphManager";
    import { GraphView } from "../../js/app/graph/GraphView";
    import { LinkByName } from "../../js/app/graph/LinkByName";
    import { ShellContext } from "../shell/ShellContext";
    import GraphLinkPicker from "./GraphLinkPicker.svelte";

    interface Props {
        repoId: string;
        // The note in the middle.
        path: string;
        // Changes when the notes around this one change, and the graph is then read again.
        around: string;
        onopen: (path: string) => void;
        // The color token of each note that shows.
        oncolors?: (colors: Map<string, string>) => void;
    }
    let { repoId, path, around, onopen, oncolors }: Props = $props();

    const shell = ShellContext.use();
    const manager = new GraphManager(
        shell.api,
        untrack(() => repoId),
        shell.looks,
    );
    const view = new GraphView(manager);
    const links = new LinkByName(manager, shell.overlays);
    let element: HTMLCanvasElement;
    let canvas: GraphCanvas | null = null;

    let scene = $derived(manager.scene);
    // The note that the picker adds a link to, while it is open.
    let linking = $state<string | null>(null);

    function title(of: string): string {
        return view.node(of)?.title ?? of;
    }

    async function link(from: string, to: string): Promise<void> {
        const yes = await shell.overlays.confirm.ask({
            title: "Link to another note",
            body: `Add a link to ${title(to)} at the end of ${title(from)}?`,
            action: "Add link",
        });
        if (!yes) return;
        await links.add(from, to);
    }

    onMount(() => {
        const made = new GraphCanvas(element, view, {
            open: onopen,
            pick: () => {},
            menu: () => {},
            link: (from, to) => void link(from, to),
            ask: (from) => (linking = from),
        });
        // A small picture: less free height, and the page shows through.
        made.camera.roomY = 64;
        made.clear = true;
        canvas = made;
    });

    $effect(() => {
        void around;
        void untrack(() => manager.load());
    });

    $effect(() => {
        void $scene;
        view.focus(path, 1);
        canvas?.refit();
        oncolors?.(new Map(view.nodes.map((node) => [node.path, node.color])));
    });

    onDestroy(() => {
        canvas?.destroy();
        view.destroy();
    });
</script>

<!-- A wheel over the small graph scrolls the note, and does not zoom. -->
<div class="mini" onwheelcapture={(event) => event.stopPropagation()}>
    <canvas bind:this={element} aria-hidden="true"></canvas>
</div>

{#if linking}
    <GraphLinkPicker
        {manager}
        {links}
        from={linking}
        shows={(note) => view.nodes.some((node) => node.path === note)}
        onclose={() => (linking = null)}
    />
{/if}

<style>
    .mini {
        flex: none;
        width: var(--width-relations);
        max-width: 100%;
        height: var(--height-mini);
    }

    canvas {
        display: block;
        width: 100%;
        height: 100%;
        touch-action: none;
    }
</style>
