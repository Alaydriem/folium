<script lang="ts">
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import { onDestroy } from "svelte";
    import { CodeColors } from "../../js/app/code/CodeColors";
    import type { Api } from "../../js/app/services/Api";

    interface Props {
        api: Api;
        repoId: string;
        path: string;
        // When the file last changed, so that it is read again then.
        changed: number;
        // Whether the card is near the screen. Only then the file is read.
        seen: boolean;
    }
    let { api, repoId, path, changed, seen }: Props = $props();

    let parts = $state.raw<{ text: string; className: string }[]>([]);

    // The file and the time of the read that was started last.
    let asked = "";
    // Grows with each read, so that a newer one ends an older one.
    let latest = 0;
    onDestroy(() => (latest += 1));

    async function read(file: string): Promise<void> {
        const mine = ++latest;
        try {
            const head = await api.textHead(repoId, file);
            const name = file.slice(file.lastIndexOf("/") + 1);
            const colored = head === null ? [] : await CodeColors.of(head, name);
            if (mine === latest) parts = colored;
        } catch {
            // It is asked for again when the card comes back into view.
            if (mine === latest) asked = "";
            await warn("the first lines of a file were not read", { repo_id: repoId });
        }
    }

    $effect(() => {
        const wanted = `${path}\n${changed}`;
        if (!seen || wanted === asked) return;
        asked = wanted;
        void read(path);
    });
</script>

<pre>{#each parts as part, at (at)}<span class={part.className}>{part.text}</span>{/each}</pre>

<style>
    pre {
        height: 100%;
        margin: 0;
        padding: var(--size-14);
        overflow: hidden;
        /* A line that does not fit whole goes to a next column, which is out of view. */
        column-count: 1;
        column-fill: auto;
        column-gap: 100vw;
        orphans: 1;
        widows: 1;
        background: var(--color-base);
        color: var(--color-ink);
        font-family: var(--font-mono);
        font-size: var(--type-12);
        line-height: var(--leading-20);
        text-align: left;
        white-space: pre;
    }
</style>
