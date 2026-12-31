<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import type { Link } from "../../js/bindings";
    import { GraphManager } from "../../js/app/graph/GraphManager";
    import { LinkPlace } from "../../js/app/graph/LinkPlace";
    import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
    import { SearchJumps } from "../search/SearchJumps";
    import { ShellContext } from "../shell/ShellContext";
    import GraphPane from "./GraphPane.svelte";

    interface Props {
        repo: string;
        // The note in the middle of the graph.
        path: string;
        active?: boolean;
        shown?: boolean;
        onClose: () => void;
    }
    let { repo, path, active = true, shown = true, onClose }: Props = $props();

    const shell = ShellContext.use();
    const id = untrack(() => repo);
    const manager = new GraphManager(shell.api, id, shell.looks);
    onDestroy(manager.watch(shell.events));

    // The graph stays beside the note that opens from it.
    async function open(of: string): Promise<void> {
        NoteGraphRequests.shared.show(id, of);
        await shell.tabs.open({ kind: "note", repoId: id, path: of });
    }

    async function line(link: Link): Promise<void> {
        await open(link.from_path);
        await tick();
        SearchJumps.ask(LinkPlace.hit(id, link));
    }
</script>

<GraphPane
    {manager}
    overlays={shell.overlays}
    {path}
    {active}
    {shown}
    onopen={(of) => void open(of)}
    onfocus={(of) => void open(of)}
    onclose={onClose}
    online={(link) => void line(link)}
/>
