<script lang="ts">
    import type { Attachment } from "svelte/attachments";
    import { MenuBuilder } from "../../js/app/MenuBuilder";
    import { MenuTarget } from "../../js/app/overlay/MenuTarget";
    import type { TreeEntry } from "../../js/bindings/TreeEntry";
    import { EntryLook } from "../look/parts/EntryLook";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import { RowMark } from "./RowMark";
    import type { ShellServices } from "./ShellServices";
    import { TabLook } from "./TabLook";
    import { TabState } from "./TabState";
    import { TargetKinds } from "./TargetKinds";
    import TreeSlot from "./TreeSlot.svelte";

    interface Props {
        services: ShellServices;
        repoId: string;
        onopened?: () => void;
    }
    let { services, repoId, onopened }: Props = $props();

    const trees = $derived(services.tree.trees);
    const looks = $derived(services.looks.looks);
    const tabState = $derived(services.tabs.state);
    const look = $derived($looks[repoId]);

    // A pin of a file that is gone shows nothing. It comes back with the file.
    const pinned = $derived.by(() => {
        const tree = $trees[repoId];
        const pins = look?.pins ?? [];
        if (!tree || pins.length === 0) return [];
        const byPath = new Map(tree.entries.map((entry) => [entry.path, entry]));
        return pins.flatMap((path) => byPath.get(path) ?? []);
    });
    const selected = $derived.by(() => {
        const tab = $tabState.tabs.find((entry) => entry.id === $tabState.activeId);
        const target = TabState.target(tab);
        return target?.repoId === repoId ? target.path : undefined;
    });

    let menuPath = $state<string | null>(null);

    function open(entry: TreeEntry, newTab: boolean): void {
        const kind = TargetKinds.of(entry.kind);
        if (kind) void services.tabs.open({ kind, repoId, path: entry.path }, { newTab });
        else void services.api.openExternal(repoId, entry.path);
        onopened?.();
    }

    // One attachment for each path, as in the file list.
    const menuTargets = new Map<string, Attachment<HTMLElement>>();

    function menu(entry: TreeEntry): Attachment<HTMLElement> {
        const kept = menuTargets.get(entry.path);
        if (kept) return kept;
        const attach = MenuTarget.attach({
            title: EntryLook.label(entry.name),
            detail: TabLook.folders(entry.path),
            kind: EntryLook.icon(entry.kind),
            entries: () => {
                menuPath = entry.path;
                return new MenuBuilder(services).entry(repoId, entry);
            },
            overlays: services.overlays,
            onclose: () => (menuPath = null),
        });
        menuTargets.set(entry.path, attach);
        return attach;
    }
</script>

{#if pinned.length > 0}
    <div class="pinned" role="group" aria-label="Pinned">
        <SectionLabel text="Pinned" inset />
        {#each pinned as entry (entry.path)}
            <TreeSlot
                plain
                label={EntryLook.label(entry.name)}
                selected={entry.path === selected}
                menuOpen={entry.path === menuPath}
                mark={RowMark.pinned(entry.kind, look!.folderOf(entry.path))}
                menu={menu(entry)}
                onclick={(event) => open(entry, event.ctrlKey || event.metaKey)}
                onauxclick={(event) => event.button === 1 && open(entry, true)}
            />
        {/each}
    </div>
{/if}

<style>
    .pinned {
        display: flex;
        flex: 0 1 auto;
        flex-direction: column;
        max-height: 40%;
        overflow-y: auto;
        scrollbar-width: thin;
    }
</style>
