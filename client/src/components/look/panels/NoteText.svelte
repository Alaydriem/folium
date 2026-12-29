<script lang="ts">
    import type { Snippet } from "svelte";
    import NoteTitle from "./NoteTitle.svelte";

    interface Props {
        title?: string;
        // See `NoteTitle`.
        onrename?: (name: string, entered: boolean) => Promise<boolean>;
        ondone?: () => void;
        // The folders of the note, joined with " / ". The middle is cut when it is too long.
        folder?: string;
        // The name of the notebook, when there are several.
        notebook?: string;
        // Goes to the notebook. Without it the name is text.
        onnotebook?: () => void;
        // The head lies over a cover picture.
        overCover?: boolean;
        meta?: Snippet;
        // The text of the note: the editor in the app.
        children?: Snippet;
    }
    let {
        title = "",
        onrename,
        ondone,
        folder = "",
        notebook = "",
        onnotebook,
        overCover = false,
        meta,
        children,
    }: Props = $props();

    // The last folder stays whole, and the ones before it give way.
    const last = $derived(folder.lastIndexOf(" / "));
    const head = $derived(last < 0 ? "" : folder.slice(0, last));
    const tail = $derived(last < 0 ? folder : folder.slice(last));
</script>

<article class="note-text">
    <header>
        {#if folder || notebook}
            <span class={["folder", { over: overCover, named: notebook }]}>
                {#if notebook && onnotebook}
                    <button type="button" class="notebook" onclick={onnotebook}>{notebook}</button>
                {:else if notebook}
                    <span class="notebook">{notebook}</span>
                {/if}
                {#if folder}
                    <span class="path">
                        {#if notebook}<span class="slash">{" / "}</span>{/if}{#if head}<span
                                class="start"
                            >
                                {head}
                            </span>{/if}<span class="end">{tail}</span>
                    </span>
                {/if}
            </span>
        {/if}
        {#if title}<NoteTitle {title} {onrename} {ondone} />{/if}
        {@render meta?.()}
    </header>
    {@render children?.()}
</article>

<style>
    .note-text {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-22);
        width: 100%;
        min-width: 0;
    }

    header {
        display: flex;
        flex-direction: column;
        gap: var(--size-8);
        width: 100%;
        min-width: 0;
    }

    .folder {
        display: flex;
        min-width: 0;
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        white-space: pre;
    }

    .notebook {
        flex: none;
        max-width: 100%;
        overflow: hidden;
        color: inherit;
        font: inherit;
        text-overflow: ellipsis;
    }

    .path {
        display: flex;
        min-width: 0;
    }

    .slash {
        flex: none;
    }

    @media (pointer: coarse) {
        button.notebook {
            min-height: var(--size-touch);
        }
    }

    .over {
        color: var(--color-ink);
    }

    .start {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .end {
        flex: none;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    /* The top bar of a phone names the folder, but not the notebook. */
    @container folium (max-width: 559.98px) {
        .folder:not(.named),
        .path {
            display: none;
        }
    }
</style>
