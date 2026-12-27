<script lang="ts">
    import { onMount } from "svelte";
    import ScreenBar from "../library/ScreenBar.svelte";
    import { ShellContext } from "../shell/ShellContext";
    import StateView from "../shell/StateView.svelte";
    import { TabLook } from "../shell/TabLook";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
    }
    let { repoId, path }: Props = $props();

    const { api } = ShellContext.use();
    let url = $state<string | null>(null);
    let failed = $state(false);

    onMount(async () => {
        try {
            url = await api.fileUrl(repoId, path);
        } catch {
            failed = true;
        }
    });
</script>

<div class="image-screen">
    <ScreenBar {repoId} {path} kind="Image" />
    {#if failed}
        <StateView title="{TabLook.name(path)} did not open" />
    {:else if url}
        <div class="image"><img src={url} alt={TabLook.name(path)} /></div>
    {/if}
</div>

<style>
    .image-screen {
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--color-surface);
    }

    .image {
        display: flex;
        flex: 1;
        align-items: center;
        justify-content: center;
        min-height: 0;
        padding: var(--size-26);
    }

    img {
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
        border-radius: var(--radius-card);
    }
</style>
