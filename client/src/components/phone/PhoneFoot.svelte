<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import type { RepoChanged } from "../../js/bindings";
    import { OutsideFile } from "../../js/app/outside/OutsideFile";
    import { ShellContext } from "../shell/ShellContext";
    import { PhoneWords } from "./PhoneWords";

    interface Props {
        repoId: string;
        path: string;
    }
    let { repoId, path }: Props = $props();

    const { api, events } = ShellContext.use();
    let words = $state("");

    async function read(repo: string, note: string): Promise<void> {
        try {
            const document = await api.openDocument(repo, note);
            if (repo === repoId && note === path) words = PhoneWords.label(document.text);
        } catch {
            words = "";
        }
    }

    $effect(() => {
        const [repo, note] = [repoId, path];
        untrack(() => void read(repo, note));
    });

    let unlisten: (() => void) | null = null;
    let gone = false;
    const changedHere = (changed: RepoChanged) => {
        if (changed.repo_id === repoId && changed.paths.includes(path)) {
            void read(repoId, path);
        }
    };
    // A file in no notebook has an event of its own.
    const listening = untrack(() => OutsideFile.is(repoId))
        ? events.onOutsideChanged(changedHere)
        : events.onRepoChanged(changedHere);
    void listening.then((stop) => {
        if (gone) stop();
        else unlisten = stop;
    });
    onDestroy(() => {
        gone = true;
        unlisten?.();
    });
</script>

<footer class="foot" data-bar="foot">
    <span>Tap the text to edit</span>
    <span>{words}</span>
</footer>

<style>
    .foot {
        display: flex;
        flex: none;
        justify-content: space-between;
        gap: var(--size-10);
        padding: var(--size-10) var(--inset-phone) max(var(--size-14), var(--inset-bottom));
        background: var(--color-surface);
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }
</style>
