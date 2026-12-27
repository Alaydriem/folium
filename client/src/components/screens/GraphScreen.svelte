<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import { get } from "svelte/store";
    import { GraphManager } from "../../js/app/graph/GraphManager";
    import type { MapRequest } from "../../js/app/graph/MapRequest";
    import { MapRequests } from "../../js/app/graph/MapRequests";
    import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
    import GraphPane from "../graph/GraphPane.svelte";
    import { ShellContext } from "../shell/ShellContext";

    interface Props {
        repoId: string;
        // The note in the middle. Without it, the whole repo shows.
        path?: string;
        active: boolean;
    }
    let { repoId, path, active }: Props = $props();

    const shell = ShellContext.use();
    const repo = untrack(() => repoId);
    const manager = new GraphManager(shell.api, repo, shell.looks);
    const { repos } = shell.repos;
    let name = $derived($repos.find((one) => one.id === repo)?.name ?? "All folders");
    onDestroy(manager.watch(shell.events));
    const asked = MapRequests.shared.asked;
    let goto = $derived($asked?.repoId === repo && !path ? $asked : null);
    const failed = manager.failed;
    // The request that this page was asked to show.
    let held: MapRequest | null = null;

    function drop(): void {
        if (held && get(asked) === held) MapRequests.shared.done();
        held = null;
    }

    // A request that is not shown now must not move the map at a later time.
    $effect(() => {
        if (active && goto) held = goto;
        if (!active || $failed) drop();
    });
    onDestroy(drop);

    function open(of: string): void {
        void shell.tabs.open({ kind: "note", repoId: repo, path: of }, { newTab: true });
    }

    function focus(of: string): void {
        NoteGraphRequests.shared.show(repo, of);
        open(of);
    }
</script>

<GraphPane
    {manager}
    overlays={shell.overlays}
    {path}
    {name}
    {active}
    legend
    onopen={open}
    onfocus={focus}
    {goto}
    onshown={() => MapRequests.shared.done()}
/>
