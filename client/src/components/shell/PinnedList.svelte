<script lang="ts">
    import { untrack } from "svelte";
    import type { Attachment } from "svelte/attachments";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { MenuTarget } from "../../js/app/overlay/MenuTarget";
    import type { Repo } from "../../js/bindings/Repo";
    import type { TreeEntry } from "../../js/bindings/TreeEntry";
    import { EntryLook } from "../look/parts/EntryLook";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import { RowMark } from "./RowMark";
    import type { ShellServices } from "./ShellServices";
    import { TabLook } from "./TabLook";
    import { TabState } from "./TabState";
    import { TargetKinds } from "./TargetKinds";
    import TreeSlot from "./TreeSlot.svelte";
    import { UnreadEntry } from "./UnreadEntry";

    interface Props {
        services: ShellServices;
        // The notebooks that are shown.
        repos: Repo[];
        onopened?: () => void;
    }
    let { services, repos, onopened }: Props = $props();

    const trees = $derived(services.tree.trees);
    const looks = $derived(services.looks.looks);
    const tabState = $derived(services.tabs.state);
    const target = $derived(
        TabState.target($tabState.tabs.find((entry) => entry.id === $tabState.activeId)),
    );

    // The pins are a small file of their own, so they are read for a closed notebook too.
    $effect(() => {
        const wanted = repos.filter((repo) => !repo.missing);
        untrack(() => {
            for (const repo of wanted) {
                if (!$looks[repo.id]) void services.looks.load(repo.id);
            }
        });
    });

    // A pin of a file that is gone shows nothing. It comes back with the file. A notebook whose
    // files are not read shows each pin by its name.
    const pinned = $derived(
        repos.flatMap((repo) => {
            const pins = repo.missing ? [] : ($looks[repo.id]?.pins ?? []);
            const tree = $trees[repo.id];
            const byPath = tree && new Map(tree.entries.map((entry) => [entry.path, entry]));
            return pins.flatMap((path) => {
                const entry = byPath ? byPath.get(path) : UnreadEntry.of(path);
                return entry ? [{ key: `${repo.id}\n${path}`, repoId: repo.id, entry }] : [];
            });
        }),
    );

    let menuKey = $state<string | null>(null);

    function open(repoId: string, entry: TreeEntry, newTab: boolean): void {
        const kind = TargetKinds.of(entry.kind);
        if (kind) void services.tabs.open({ kind, repoId, path: entry.path }, { newTab });
        else void services.api.openExternal(repoId, entry.path);
        onopened?.();
    }

    // The menu of a file needs the files of its notebook, so they are read when a pin is
    // pointed at.
    function reach(repoId: string): void {
        if (!$trees[repoId]) void services.tree.load(repoId);
    }

    // One attachment for each pin, as in the file list.
    const menuTargets = new Map<string, Attachment<HTMLElement>>();

    function menu(key: string, repoId: string, entry: TreeEntry): Attachment<HTMLElement> {
        const kept = menuTargets.get(key);
        if (kept) return kept;
        const attach = MenuTarget.attach({
            title: EntryLook.label(entry.name),
            detail: TabLook.folders(entry.path),
            kind: EntryLook.icon(entry.kind),
            entries: () => {
                menuKey = key;
                // The entry of the tree, once it is read, in place of the one made from the name.
                const now = $trees[repoId]?.entries.find((one) => one.path === entry.path);
                return MenuBuilder.inFiles(new MenuBuilder(services).entry(repoId, now ?? entry));
            },
            overlays: services.overlays,
            onclose: () => (menuKey = null),
        });
        menuTargets.set(key, attach);
        return attach;
    }
</script>

{#if pinned.length > 0}
    <div class="pinned" role="group" aria-label="Pinned">
        <SectionLabel text="Pinned" inset />
        {#each pinned as { key, repoId, entry } (key)}
            <TreeSlot
                plain
                label={EntryLook.label(entry.name)}
                selected={target?.repoId === repoId && target.path === entry.path}
                menuOpen={key === menuKey}
                mark={RowMark.pinned(entry.kind, $looks[repoId]!.folderOf(entry.path), entry.name)}
                menu={menu(key, repoId, entry)}
                onpointerenter={() => reach(repoId)}
                onfocus={() => reach(repoId)}
                onclick={(event) => open(repoId, entry, event.ctrlKey || event.metaKey)}
                onauxclick={(event) => event.button === 1 && open(repoId, entry, true)}
            />
        {/each}
    </div>
{/if}

<style>
    .pinned {
        display: flex;
        flex: none;
        flex-direction: column;
    }
</style>
