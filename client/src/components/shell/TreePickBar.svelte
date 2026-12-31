<script lang="ts">
    import { readable } from "svelte/store";
    import { untrack } from "svelte";
    import { TreePickActions } from "../../js/app/files/TreePickActions";
    import SelectionBar from "../library/SelectionBar.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import { ShellContext } from "./ShellContext";

    interface Props {
        // For the sidebar of a wide window.
        compact?: boolean;
    }
    let { compact = false }: Props = $props();

    const services = ShellContext.use();
    const phone = PhoneContext.find();
    const small = phone?.small ?? readable(false);
    const place = phone?.state;
    const { trees, picks } = services.tree;
    const { state: picked } = picks;
    const { menu, question, panel } = services.overlays.store;
    const actions = new TreePickActions(services);

    const active = $derived($picked.repoId !== null);
    const count = $derived.by(() => {
        void [$picked, $trees];
        return actions.entries().length;
    });

    // On a phone or a tablet the way back ends the picking.
    const covers = $derived(
        active && ($small ? !place || $place?.place.view === "files" : services.platform.mobile),
    );
    $effect(() => {
        if (!covers || !phone) return;
        return untrack(() => phone.selecting(() => picks.clear()));
    });

    function keys(event: KeyboardEvent): void {
        if (!active || event.defaultPrevented || $menu || $question || $panel) return;
        const at = event.target as HTMLElement;
        if (at !== document.body && !at.closest("[role=tree], [role=toolbar]")) return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key === "Escape") picks.clear();
        else if (event.key === "Delete") void actions.delete();
        else return;
        event.preventDefault();
    }
</script>

<svelte:window onkeydown={keys} />

{#if active}
    <SelectionBar
        {compact}
        {count}
        label="Selected files"
        onmove={() => void actions.move()}
        ondelete={() => void actions.delete()}
        onclose={() => picks.clear()}
    />
{/if}
