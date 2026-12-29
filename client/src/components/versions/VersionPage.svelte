<script lang="ts">
    import { NoteHeading } from "../../js/app/editor/NoteHeading";
    import { VersionView } from "../../js/app/editor/VersionView";
    import type { Api } from "../../js/app/services/Api";
    import type { VersionRow } from "../../js/app/VersionRow";
    import type { VersionText } from "../../js/bindings";
    import NoteText from "../look/panels/NoteText.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { TabLook } from "../shell/TabLook";

    interface Props {
        api: Api;
        repoId: string;
        path: string;
        row: VersionRow;
        when: string;
        device: string;
        // There is no room for the list beside it.
        narrow: boolean;
        text: VersionText | null;
        failed: boolean;
        busy: boolean;
        onbringback: () => void;
        onretry: () => void;
    }
    let {
        api,
        repoId,
        path,
        row,
        when,
        device,
        narrow,
        text,
        failed,
        busy,
        onbringback,
        onretry,
    }: Props = $props();

    let holder = $state<HTMLElement>();
    const title = $derived(TabLook.name(path));
    // The text of this version, without what it removed.
    const kept = $derived(
        (text?.parts ?? [])
            .filter((part) => part.change !== "Removed")
            .map((part) => part.text)
            .join(""),
    );
    // A text that starts with its title as a heading needs no title above it.
    const repeated = $derived(NoteHeading.repeats(kept, title));
    const marks = $derived(
        row.first ? "This is the first version." : "The marks show what changed in this version.",
    );
    const saved = $derived(
        row.device === null ? "Saved by another program." : `Saved on ${device}.`,
    );

    $effect(() => {
        if (!holder || !text) return;
        const view = new VersionView(holder, api, repoId, path, text.parts);
        return () => view.destroy();
    });
</script>

{#snippet legend()}
    {#if !row.first}
        <span class="legend">
            <span class="added">Added</span>
            <span class="removed">Removed</span>
        </span>
    {/if}
{/snippet}

<div class={["version", { narrow }]}>
    <div class="scroll">
        <div class="column">
            {#if narrow}
                <div class="head">
                    <p>{saved} {marks}</p>
                    {@render legend()}
                </div>
            {:else}
                <div class="head">
                    <div class="about">
                        <p class="name">{when}, {device}</p>
                        <p>{marks}</p>
                    </div>
                    {@render legend()}
                    {#if !row.now}
                        <PillButton
                            label="Bring back this version"
                            disabled={busy}
                            onclick={onbringback}
                        />
                    {/if}
                </div>
            {/if}
            {#if failed}
                <p class="failure" role="alert">Could not read this version.</p>
                <div class="retry">
                    <PillButton kind="quiet" label="Try again" onclick={onretry} />
                </div>
            {:else if text}
                <NoteText title={repeated ? "" : title} folder={TabLook.folders(path)}>
                    <div bind:this={holder}></div>
                </NoteText>
            {/if}
        </div>
    </div>
    {#if narrow && !row.now}
        <div class="foot">
            <p>Bringing back a version makes a new one. Nothing is lost.</p>
            <PillButton label="Bring back this version" disabled={busy} onclick={onbringback} />
        </div>
    {/if}
</div>

<style>
    .version {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
    }

    .scroll {
        flex: 1;
        min-height: 0;
        overflow: auto;
        padding: var(--size-30) var(--size-76) var(--size-48);
    }

    .column {
        display: flex;
        flex-direction: column;
        gap: var(--size-34);
        max-width: var(--width-page);
    }

    .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-18);
    }

    p {
        margin: 0;
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .about {
        flex: 1;
        min-width: var(--size-200);
    }

    .name {
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .legend {
        display: flex;
        gap: var(--size-16);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .added {
        color: var(--color-leaf);
    }

    .removed {
        color: var(--color-clay);
        text-decoration: line-through;
    }

    .failure {
        color: var(--color-clay);
    }

    .retry {
        display: flex;
    }

    .narrow .scroll {
        padding: var(--size-16) var(--inset-phone) var(--size-34);
    }

    .narrow .column {
        gap: var(--size-22);
    }

    .narrow .head {
        flex-direction: column;
        align-items: flex-start;
        gap: var(--size-6);
    }

    .foot {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-14);
        padding: var(--size-18) var(--inset-phone) max(var(--size-24), var(--inset-bottom));
        background: var(--color-group);
    }

    .foot :global(.pill) {
        width: 100%;
    }
</style>
