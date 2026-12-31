<script lang="ts">
    import type { Snippet } from "svelte";
    import type { CountedText } from "../../js/app/editor/CountedText";
    import { NoteDetails } from "../../js/app/editor/NoteDetails";
    import { NotePanelChoice } from "../../js/app/editor/NotePanelChoice";
    import { NoteRelations } from "../../js/app/editor/NoteRelations";
    import type { NoteTarget } from "../../js/app/editor/NoteTarget";
    import { NoteTargets } from "../../js/app/editor/NoteTargets";
    import type { NoteDates, NoteLinks } from "../../js/bindings";
    import NotePanel from "../look/panels/NotePanel.svelte";
    import NoteInfo from "./NoteInfo.svelte";
    import NoteRelationsColumn from "./NoteRelationsColumn.svelte";

    interface Props {
        repoId: string;
        path: string;
        title: string;
        text: string;
        counts: CountedText;
        selected: CountedText | null;
        dates: NoteDates | null | "failed";
        links: NoteLinks;
        // The full folder of a file in no notebook. Its panel has no relations.
        folder?: string;
        onclose?: () => void;
        onexpand: () => void;
        onopen: (path: string) => void;
        onheading: (name: string) => void;
        onfollow: (target: NoteTarget, event: MouseEvent) => void;
        // Under the relations.
        more?: Snippet;
    }
    let {
        repoId,
        path,
        title,
        text,
        counts,
        selected,
        dates,
        links,
        folder,
        onclose,
        onexpand,
        onopen,
        onheading,
        onfollow,
        more,
    }: Props = $props();

    const choice = NotePanelChoice.shared;
    const { tab } = choice;

    let targets = $derived(NoteTargets.of(links, path));
    let backlinks = $derived(NoteRelations.backlinks(links, path));
    let headings = $derived(NoteDetails.headings(text, title));
    let around = $derived(
        [
            ...links.incoming.map((link) => link.from_path),
            ...links.outgoing.map((link) => link.to_path),
        ]
            .sort()
            .join("\n"),
    );
</script>

{#snippet info()}
    <NoteInfo
        {counts}
        {selected}
        {dates}
        {folder}
        media={targets.media}
        files={targets.files}
        {onfollow}
    />
{/snippet}

{#snippet relations()}
    <NoteRelationsColumn
        {repoId}
        {path}
        {backlinks}
        {headings}
        {around}
        {onexpand}
        {onopen}
        {onheading}
    />
    {@render more?.()}
{/snippet}

<NotePanel
    tab={$tab}
    ontab={(chosen) => void choice.setTab(chosen)}
    {onclose}
    {info}
    {relations}
    infoOnly={folder !== undefined}
/>
