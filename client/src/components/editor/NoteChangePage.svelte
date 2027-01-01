<script lang="ts">
    import { NoteWidth } from "../look/frames/NoteWidth";
    import PillButton from "../look/parts/PillButton.svelte";
    import ChangeText from "../versions/ChangeText.svelte";
    import type { Api } from "../../js/app/services/Api";
    import type { VersionText } from "../../js/bindings";

    interface Props {
        api: Api;
        repoId: string;
        path: string;
        notebook?: string;
        // On a phone the bar above says what the page is, and its Back ends it.
        small: boolean;
        // Who changed the note, and when.
        line: string;
        text: VersionText | null;
        failed: boolean;
        busy: boolean;
        onbringback: () => void;
        ondone: () => void;
        onretry: () => void;
    }
    let {
        api,
        repoId,
        path,
        notebook,
        small,
        line,
        text,
        failed,
        busy,
        onbringback,
        ondone,
        onretry,
    }: Props = $props();

    const { value: chosen } = NoteWidth;
    const fixed = $derived($chosen.choice === "fixed");
</script>

<div class={["change", { small }]}>
    <div class="scroll">
        {#if !small}
            <div class="head">
                <div class="about">
                    <p class="name">Changed since you last read it</p>
                    <p>{line}</p>
                </div>
                <PillButton
                    kind="quiet"
                    label="Bring back the old text"
                    disabled={busy}
                    onclick={onbringback}
                />
                <PillButton label="Done" disabled={busy} onclick={ondone} />
            </div>
        {/if}
        <div
            class="column"
            style:max-width={fixed ? `calc(${$chosen.px}px + 2 * var(--inset))` : null}
            style:margin-inline={fixed ? "auto" : null}
        >
            {#if failed}
                <p class="failure" role="alert">Could not read this change.</p>
                <div class="retry">
                    <PillButton kind="quiet" label="Try again" onclick={onretry} />
                </div>
            {:else if text}
                <ChangeText
                    {api}
                    {repoId}
                    {path}
                    notebook={small ? undefined : notebook}
                    parts={text.parts}
                />
            {/if}
        </div>
    </div>
    {#if small}
        <div class="foot">
            <PillButton
                kind="quiet"
                label="Bring back the old text"
                disabled={busy}
                onclick={onbringback}
            />
        </div>
    {/if}
</div>

<style>
    .change {
        --inset: var(--inset-note);
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        container: note-change / inline-size;
        background: var(--color-surface);
    }

    .scroll {
        flex: 1;
        min-height: 0;
        overflow: auto;
        padding-bottom: var(--size-48);
    }

    .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-12);
        padding: var(--size-30) var(--size-56) 0 var(--inset);
    }

    .about {
        flex: 1;
        min-width: var(--size-200);
    }

    p {
        margin: 0;
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .name {
        color: var(--color-ink);
        font-size: var(--type-15);
        line-height: var(--leading-24);
    }

    .column {
        max-width: calc(var(--width-page) + 2 * var(--inset));
        padding: var(--size-34) var(--inset) 0;
    }

    .failure {
        color: var(--color-clay);
    }

    .retry {
        display: flex;
        padding-top: var(--size-14);
    }

    .small .column {
        padding: var(--size-12) var(--inset-phone) 0;
    }

    .foot {
        display: flex;
        flex: none;
        flex-direction: column;
        padding: var(--size-18) var(--inset-phone) max(var(--size-24), var(--inset-bottom));
        background: var(--color-group);
    }

    .foot :global(.pill) {
        width: 100%;
    }

    /* As beside the text of the note. */
    @container note-change (max-width: 871.98px) {
        .head,
        .column {
            --inset: var(--inset-note-tablet);
        }

        .head {
            padding-right: var(--inset);
        }
    }
</style>
