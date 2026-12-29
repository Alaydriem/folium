<script lang="ts">
    import type { Attachment } from "svelte/attachments";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { MenuTarget } from "../../js/app/overlay/MenuTarget";
    import type { Repo } from "../../js/bindings/Repo";
    import type { TreeEntry } from "../../js/bindings/TreeEntry";
    import { EntryLook } from "../look/parts/EntryLook";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import type { ShellServices } from "./ShellServices";
    import { TabState } from "./TabState";
    import HiddenIdeas from "./HiddenIdeas.svelte";
    import TreeSlot from "./TreeSlot.svelte";

    interface Props {
        services: ShellServices;
        repos: Repo[];
        onopened?: () => void;
    }
    let { services, repos, onopened }: Props = $props();

    const trees = $derived(services.tree.trees);
    const tabState = $derived(services.tabs.state);
    const target = $derived(
        TabState.target($tabState.tabs.find((entry) => entry.id === $tabState.activeId)),
    );

    const groups = $derived(
        repos.flatMap((repo) => {
            const folder = `${repo.settings.inbox_folder}/`;
            const notes = ($trees[repo.id]?.entries ?? []).filter(
                (entry) => entry.kind === "Note" && entry.path.startsWith(folder),
            );
            return notes.length ? [{ repo, notes }] : [];
        }),
    );

    let list = $state<HTMLDivElement>();

    // The keys of a row of the file list, through the groups as one list.
    function keys(event: KeyboardEvent, repoId: string, entry: TreeEntry): void {
        if (new MenuBuilder(services).key(event, repoId, entry)) return;
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const rows = [...(list?.querySelectorAll<HTMLElement>("button") ?? [])];
        const at = rows.indexOf(event.currentTarget as HTMLElement);
        let next: number;
        if (event.key === "ArrowDown") next = at + 1;
        else if (event.key === "ArrowUp") next = at - 1;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = rows.length - 1;
        else return;
        event.preventDefault();
        rows[next]?.focus();
    }

    function open(repoId: string, path: string, newTab: boolean): void {
        void services.tabs.open({ kind: "note", repoId, path }, { newTab });
        onopened?.();
    }

    // One attachment for each row, as in the file list.
    const menuTargets = new Map<string, Attachment<HTMLElement>>();

    function menu(repoId: string, entry: TreeEntry): Attachment<HTMLElement> {
        const key = `${repoId}\n${entry.path}`;
        const kept = menuTargets.get(key);
        if (kept) return kept;
        const attach = MenuTarget.attach({
            title: EntryLook.label(entry.name),
            entries: () => new MenuBuilder(services).entry(repoId, entry),
            overlays: services.overlays,
        });
        menuTargets.set(key, attach);
        return attach;
    }
</script>

<div class="inbox" role="presentation" bind:this={list}>
    {#each groups as { repo, notes } (repo.id)}
        <div class="group" role="group" aria-label="Inbox of {repo.name}">
            <SectionLabel text={repo.name} inset />
            {#each notes as entry (entry.path)}
                <TreeSlot
                    plain
                    label={EntryLook.label(entry.name)}
                    selected={target?.repoId === repo.id && target.path === entry.path}
                    menu={menu(repo.id, entry)}
                    onkeydown={(event) => keys(event, repo.id, entry)}
                    onclick={(event) => open(repo.id, entry.path, event.ctrlKey || event.metaKey)}
                    onauxclick={(event) => event.button === 1 && open(repo.id, entry.path, true)}
                />
            {/each}
        </div>
    {:else}
        <p class="note">The Inbox has no ideas.</p>
    {/each}
    <HiddenIdeas {services} />
</div>

<style>
    .inbox {
        display: flex;
        flex-direction: column;
        gap: var(--size-8);
    }

    .group {
        display: flex;
        flex: none;
        flex-direction: column;
    }

    .note {
        margin: 0;
        padding: 0 var(--size-9);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }
</style>
