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
        {#if folder}
            <span class={["folder", { over: overCover }]} title={folder}>
                {#if head}<span class="start">{head}</span>{/if}<span class="end">{tail}</span>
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
</style>
