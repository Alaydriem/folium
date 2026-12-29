<script lang="ts">
    import { onDestroy, tick, untrack } from "svelte";
    import type { LinkByName } from "../../js/app/graph/LinkByName";
    import type { PictureSource } from "../../js/app/graph/PictureSource";
    import type { PickerChoice } from "../../js/app/search/PickerChoice";
    import { PhoneContext } from "../phone/PhoneContext";
    import Picker from "../search/Picker.svelte";
    import { ShellContext } from "../shell/ShellContext";

    // The picker for a link from one note of a graph.
    interface Props {
        manager: PictureSource;
        links: LinkByName;
        from: string;
        // Whether the picture that shows has this note.
        shows: (note: string) => boolean;
        onclose: () => void;
    }
    let { manager, links, from, shows, onclose }: Props = $props();

    const { api } = ShellContext.use();
    const phone = PhoneContext.find();
    const note = untrack(() => manager.noteOf(from));
    // Taken before the picker takes the focus.
    const before = document.activeElement;

    function pick(choice: PickerChoice): void {
        const of = from;
        const has = shows;
        onclose();
        // The picture is drawn again after the link is in the note.
        void links.take(of, choice, api, async (to) => {
            await tick();
            return has(to);
        });
    }

    $effect(() => phone?.over(() => onclose()));
    onDestroy(() => {
        if (before instanceof HTMLElement && before.isConnected) before.focus();
    });
</script>

<Picker repoId={note.id} fromPath={note.path} start="notes" linkOnly only onpick={pick} {onclose} />
