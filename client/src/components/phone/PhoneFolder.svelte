<script lang="ts">
    import { NoteDetails } from "../../js/app/editor/NoteDetails";
    import { TreeManager } from "../../js/app/TreeManager";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { RowMark } from "../shell/RowMark";
    import { ShellContext } from "../shell/ShellContext";
    import { PhoneContext } from "./PhoneContext";
    import PhoneEntries from "./PhoneEntries.svelte";

    interface Props {
        repoId: string;
        path: string;
    }
    let { repoId, path }: Props = $props();

    const services = ShellContext.use();
    const phone = PhoneContext.find()!;
    const { trees } = services.tree;
    const { looks } = services.looks;

    const tree = $derived($trees[repoId]);
    const name = $derived(path.slice(path.lastIndexOf("/") + 1));
    const mark = $derived(
        RowMark.folder($looks[repoId]?.folderOf(path) ?? { icon: null, color: null }),
    );
    // The folders down to this one, so that its own rows are listed.
    const open = $derived(path.split("/").map((_, at, parts) => parts.slice(0, at + 1).join("/")));
    const lines = $derived(TreeManager.lines(tree?.entries ?? [], open));
    const entries = $derived(
        lines
            .map((line) => line.entry)
            .filter((entry) => entry.path.slice(0, entry.path.lastIndexOf("/")) === path),
    );
    const count = $derived(lines.find((line) => line.entry.path === path)?.entry.note_count ?? 0);
</script>

<section class="folder" aria-label={name}>
    <div class="top">
        <PhoneTop onback={() => void phone.back()}>
            {#snippet end()}
                <RoundButton aria-label="Search" onclick={() => services.search()} />
            {/snippet}
        </PhoneTop>
    </div>
    <div class="content">
        <header>
            <Glyph name={mark.glyph} color={mark.color} />
            <div>
                <h1>{name}</h1>
                <p>{count} {count === 1 ? "note" : "notes"}</p>
            </div>
        </header>
        {#if tree && !tree.paths.has(path)}
            <p>This folder is gone.</p>
        {:else if entries.length > 0}
            <RowGroup>
                <PhoneEntries
                    {repoId}
                    {entries}
                    detail={(entry) =>
                        entry.kind === "Folder"
                            ? String(entry.note_count || "")
                            : NoteDetails.day(entry.modified_ms, new Date())}
                    mark={(entry) =>
                        entry.kind === "Folder"
                            ? RowMark.folder(
                                  $looks[repoId]?.folderOf(entry.path) ?? {
                                      icon: null,
                                      color: null,
                                  },
                              )
                            : RowMark.file(entry.kind)}
                />
            </RowGroup>
        {/if}
    </div>
</section>

<style>
    .folder {
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--color-surface);
    }

    .top {
        flex: none;
        padding: 0 var(--size-18);
    }

    .content {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-20);
        min-height: 0;
        padding: var(--size-12) var(--size-18) var(--size-24);
        overflow-y: auto;
    }

    header {
        --glyph-size: var(--size-38);
        display: flex;
        align-items: center;
        gap: var(--size-14);
        padding: 0 var(--size-8);
    }

    h1 {
        margin: 0;
        overflow-wrap: anywhere;
        color: var(--color-ink);
        font-size: var(--type-32);
        font-weight: 700;
        line-height: var(--size-38);
        letter-spacing: var(--tracking-head);
    }

    p {
        margin: 0;
        color: var(--color-quiet);
        font-size: var(--type-14);
        line-height: var(--leading-22);
    }
</style>
