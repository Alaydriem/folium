<script lang="ts">
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import type { Repo } from "../../js/bindings/Repo";
    import type { SyncState } from "../../js/bindings/SyncState";
    import { CloneText } from "./CloneText";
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

    const branches = $derived(services.repos.waiting.missing);
    const gone = $derived($branches[repo.id]);

    const detail = $derived(repo.missing ? "Folder not found" : new SyncLook(sync, now).label);

    function more(event: MouseEvent): void {
        const entries = new MenuBuilder(services).for({ kind: "repo", repoId: repo.id });
        services.overlays.contextMenu.open(event, repo.name, entries);
    }
</script>

<li class={{ missing: repo.missing }}>
    <RepoCard
        name={repo.name}
        color={RepoDye.of(repo.settings)}
        icon={RepoDye.shownIcon(repo.settings)}
        {detail}
        note={repo.root}
        {selected}
        {onchoose}
        onmore={more}
    />
    {#if gone}<p class="gone">{CloneText.gone(gone)}</p>{/if}
</li>

<style>
    .gone {
        margin: 0;
        padding: 0 var(--size-16) var(--size-10);
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--size-19);
    }

    .missing :global(.detail) {
        color: var(--color-sun);
    }
</style>
