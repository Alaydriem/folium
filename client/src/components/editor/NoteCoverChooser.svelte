<script lang="ts">
    import CoverPicker from "../look/panels/CoverPicker.svelte";
    import type { CoverPicture } from "../look/panels/CoverPicture";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { ShellContext } from "../shell/ShellContext";

    interface Props {
        repoId: string;
        // The note that gets the cover.
        path: string;
        // The path of the present cover.
        cover: string | null;
        open: boolean;
        onopen: (open: boolean) => void;
    }
    let { repoId, path, cover, open, onopen }: Props = $props();

    const shell = ShellContext.use();
    const { trees } = shell.tree;
    let pictures = $state.raw<CoverPicture[]>([]);

    // The newest pictures of the repo come first.
    let files = $derived(
        ($trees[repoId]?.entries ?? [])
            .filter((entry) => entry.kind === "Image")
            .toSorted((a, b) => b.modified_ms - a.modified_ms),
    );

    $effect(() => {
        if (!open) return;
        const wanted = files;
        let gone = false;
        void Promise.all(
            wanted.map(async ({ path: file, name }) => {
                try {
                    return { path: file, name, image: await shell.api.fileUrl(repoId, file) };
                } catch {
                    return null;
                }
            }),
        ).then((found) => {
            if (!gone) pictures = found.filter((picture) => picture !== null);
        });
        return () => (gone = true);
    });

    async function pick(picture: string | null): Promise<void> {
        onopen(false);
        try {
            await shell.looks.setCover(repoId, path, picture);
        } catch {
            shell.overlays.toast.show("The cover was not saved.");
        }
    }
</script>

<div class={["chooser", { open }]}>
    <PillButton
        kind="quiet"
        label={cover ? "Change cover" : "Choose a cover"}
        aria-expanded={open}
        onclick={() => onopen(!open)}
    >
        {#snippet icon()}<Glyph name="image" color="currentColor" />{/snippet}
    </PillButton>
    {#if open}
        <CoverPicker {pictures} selected={cover} onpick={pick} onclose={() => onopen(false)} />
    {/if}
</div>

<style>
    .chooser {
        position: absolute;
        top: 0;
        right: 0;
        padding: var(--size-16);
        z-index: var(--layer-menu);
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: var(--size-10);
        max-width: 100%;
        max-height: 100%;
    }

    /* The button stays out of the way until the pointer or the keys come to it. */
    @media (hover: hover) {
        .chooser:not(.open) {
            opacity: 0;
        }

        .chooser:not(.open):hover,
        .chooser:not(.open):focus-within {
            opacity: 1;
        }
    }

    @container folium (max-width: 559.98px) {
        .chooser:not(.open) {
            display: none;
        }
    }
</style>
