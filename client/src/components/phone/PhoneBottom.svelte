<script lang="ts">
    import { readable } from "svelte/store";
    import { CodeKeysState } from "../../js/app/code/CodeKeysState";
    import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
    import { TreeDrag } from "../../js/app/files/TreeDrag";
    import { OutsideFile } from "../../js/app/outside/OutsideFile";
    import { FormatBarState } from "../../js/app/editor/FormatBarState";
    import CodeKeys from "../look/panels/CodeKeys.svelte";
    import EditBar from "../look/panels/EditBar.svelte";
    import FormatTools from "../look/panels/FormatTools.svelte";
    import PhoneDock from "../look/panels/PhoneDock.svelte";
    import type { SidePanelView } from "../look/panels/SidePanelView";
    import type { TabTarget } from "../shell/TabTarget";
    import { PhoneContext } from "./PhoneContext";
    import PhoneDrop from "./PhoneDrop.svelte";
    import { PhoneEdit } from "./PhoneEdit";
    import PhoneFoot from "./PhoneFoot.svelte";

    interface Props {
        // Nothing when the files show.
        target: TabTarget | null;
        // The text of a note or of code has the focus, so the keyboard is up.
        editing: boolean;
        // The keyboard lies over the lower part of the window.
        raised?: boolean;
    }
    let { target, editing, raised = false }: Props = $props();

    const phone = PhoneContext.find()!;
    const shell = phone.state;
    const graphs = NoteGraphRequests.shared.open;
    const { current } = FormatBarState;
    const { current: keys } = CodeKeysState;
    const canUndo = $derived($keys?.canUndo);
    const dragView = TreeDrag.shared.view;
    const format = $derived($current?.view);
    const { change: offered } = phone;
    // The page of a change has its own button at the bottom.
    const changeShows = $derived(
        (target?.kind === "note" &&
        $offered?.key === NoteGraphRequests.key(target.repoId, target.path ?? "")
            ? $offered.manager.showing
            : null) ?? readable(false),
    );
    // The graph of a note lies over its text, so there is no text to tap.
    const covered = $derived(
        !!target && $graphs.has(NoteGraphRequests.key(target.repoId, target.path ?? "")),
    );
    const view = $derived<SidePanelView | "none">(
        !target
            ? $shell.place.view === "inbox"
                ? "inbox"
                : "files"
            : target.kind === "library"
              ? "artifacts"
              : target.kind === "graph"
                ? "graph"
                : "none",
    );

    function go(to: SidePanelView): void {
        if (to === "files") phone.files();
        else if (to === "inbox") phone.inbox();
        else void phone.show(to === "graph" ? "graph" : "library");
    }

    let inCell = $state(PhoneEdit.inCell(document.activeElement));

    // The bar keeps the focus in the text, so the editor is the one that has it.
    function edit(tool: (view: NonNullable<ReturnType<typeof PhoneEdit.view>>) => void): void {
        const editor = PhoneEdit.view(document.activeElement);
        if (editor) tool(editor);
    }
</script>

<svelte:document
    onfocusin={(event) => (inCell = PhoneEdit.inCell(event.target as Element))}
    onfocusout={() => (inCell = false)}
/>

{#snippet tools()}
    <FormatTools
        view={$current!.editor}
        state={$format!.state}
        cell={$format!.cell}
        menu={$current!.menu}
        up
    />
{/snippet}

{#if $dragView?.pointer === "touch"}
    <PhoneDrop />
{:else if target?.kind === "note" && !$changeShows}
    {#if editing}
        <div class={["edit", { raised }]} data-bar="edit">
            <EditBar
                textOnly={inCell}
                notebook={!OutsideFile.is(target.repoId)}
                onlink={() => phone.showPicker(target.repoId, target.path ?? "", "notes")}
                onlist={() => edit(PhoneEdit.list)}
                oncheck={() => edit(PhoneEdit.check)}
                onbold={() => edit(PhoneEdit.bold)}
                onartifact={() => phone.showPicker(target.repoId, target.path ?? "", "artifacts")}
                onattach={() => edit(PhoneEdit.attach)}
                onundo={() => edit(PhoneEdit.undo)}
                children={$current && $format?.shown ? tools : undefined}
            />
        </div>
    {:else if !covered}
        <!-- The foot listens to the changes of one kind of repo, so each repo has its own. -->
        {#key target.repoId}
            <PhoneFoot repoId={target.repoId} path={target.path ?? ""} />
        {/key}
    {/if}
{:else if target?.kind === "code"}
    {#if editing && $keys}
        <div class={["edit", { raised }]} data-bar="edit">
            <CodeKeys canUndo={$canUndo} onkey={(key) => $keys.press(key)} />
        </div>
    {/if}
{:else if !target || target.kind === "library" || target.kind === "graph"}
    <div class="dock" data-bar="dock">
        <PhoneDock {view} onview={go} onidea={() => phone.idea()} />
    </div>
{/if}

<style>
    .edit {
        flex: none;
        padding-bottom: var(--inset-bottom);
        background: var(--color-base);
    }

    /* The keyboard covers the gesture bar, so no room is kept for it. */
    .raised {
        padding-bottom: 0;
    }

    .dock {
        flex: none;
        padding: var(--size-8) var(--inset-phone) max(var(--size-24), var(--inset-bottom));
        background: var(--color-surface);
    }
</style>
