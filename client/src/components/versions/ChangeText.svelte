<script lang="ts">
    import { NoteHeading } from "../../js/app/editor/NoteHeading";
    import { VersionView } from "../../js/app/editor/VersionView";
    import type { Api } from "../../js/app/services/Api";
    import type { VersionPart } from "../../js/bindings";
    import NoteText from "../look/panels/NoteText.svelte";
    import { TabLook } from "../shell/TabLook";

    interface Props {
        api: Api;
        repoId: string;
        path: string;
        parts: VersionPart[];
        // The name of the notebook, when there are several.
        notebook?: string;
    }
    let { api, repoId, path, parts, notebook }: Props = $props();

    let holder = $state<HTMLElement>();
    const title = $derived(TabLook.name(path));
    // The text as it is kept, without what was removed.
    const kept = $derived(
        parts
            .filter((part) => part.change !== "Removed")
            .map((part) => part.text)
            .join(""),
    );
    // A text that starts with its title as a heading needs no title above it.
    const repeated = $derived(NoteHeading.repeats(kept, title));

    $effect(() => {
        if (!holder) return;
        const view = new VersionView(holder, api, repoId, path, parts);
        return () => view.destroy();
    });
</script>

<NoteText title={repeated ? "" : title} folder={TabLook.folders(path)} {notebook}>
    <div bind:this={holder}></div>
</NoteText>
