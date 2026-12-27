<script lang="ts">
    import { untrack } from "svelte";
    import type { TreeEntry } from "../../js/bindings/TreeEntry";
    import { EntryLook } from "../look/parts/EntryLook";
    import type { RowMark } from "../shell/RowMark";
    import { ShellContext } from "../shell/ShellContext";
    import { TargetKinds } from "../shell/TargetKinds";
    import TreeSlot from "../shell/TreeSlot.svelte";
    import { PhoneContext } from "./PhoneContext";
    import { PhoneRowMenus } from "./PhoneRowMenus";

    interface Props {
        repoId: string;
        entries: TreeEntry[];
        detail: (entry: TreeEntry) => string;
        // Null for a row with no icon.
        mark: (entry: TreeEntry) => RowMark | null;
    }
    let { repoId, entries, detail, mark }: Props = $props();

    const services = ShellContext.use();
    const phone = PhoneContext.find()!;
    const menus = new PhoneRowMenus(
        services,
        untrack(() => () => repoId),
        (path) => entries.find((entry) => entry.path === path),
    );

    function open(entry: TreeEntry): void {
        if (entry.kind === "Folder") return phone.folder(repoId, entry.path);
        const kind = TargetKinds.of(entry.kind);
        if (kind) void services.tabs.open({ kind, repoId, path: entry.path });
        else void services.api.openExternal(repoId, entry.path);
    }
</script>

{#each entries as entry (entry.path)}
    <TreeSlot
        plain
        label={EntryLook.label(entry.name)}
        detail={detail(entry)}
        mark={mark(entry)}
        menu={menus.of(entry)}
        data-path={entry.path}
        onclick={() => open(entry)}
        onkeydown={(event) => menus.key(event, entry)}
    />
{/each}
