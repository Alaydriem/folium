<script lang="ts">
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import type { Repo } from "../../js/bindings/Repo";
    import type { SyncState } from "../../js/bindings/SyncState";
    import { RepoDye } from "./RepoDye";
    import { SyncLook } from "../look/parts/SyncLook";
    import RepoCard from "../look/panels/RepoCard.svelte";
    import type { ShellServices } from "../shell/ShellServices";

    interface Props {
        services: ShellServices;
        repo: Repo;
        state: SyncState;
        selected: boolean;
        onchoose: () => void;
    }
    let { services, repo, state: sync, selected, onchoose }: Props = $props();

    let now = $state(Date.now());
    // The age in the words goes stale while nothing else changes.
    $effect(() => {
        const timer = setInterval(() => (now = Date.now()), 30_000);
        return () => clearInterval(timer);
    });

    const detail = $derived(repo.missing ? "Folder not found" : new SyncLook(sync, now).label);

    function more(event: MouseEvent): void {
        const entries = new MenuBuilder(services).for({ kind: "repo", repoId: repo.id });
        services.overlays.contextMenu.open(event, repo.name, entries);
    }
</script>

<li class={{ missing: repo.missing }}>
    <RepoCard
        name={repo.name}
        color={RepoDye.of(repo.settings.color)}
        {detail}
        note={repo.root}
        {selected}
        {onchoose}
        onmore={more}
    />
</li>

<style>
    .missing :global(.detail) {
        color: var(--color-sun);
    }
</style>
