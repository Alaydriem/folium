<script lang="ts">
    import { onMount } from "svelte";
    import ScreenBar from "../library/ScreenBar.svelte";
    import SetSteps from "../library/SetSteps.svelte";
    import { ShellContext } from "../shell/ShellContext";
    import StateView from "../shell/StateView.svelte";
    import { TabLook } from "../shell/TabLook";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        shown?: boolean;
        set?: string;
    }
    let { repoId, path, set, active }: Props = $props();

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
    {:else}
        <!-- Its room is there before the picture, so that what is under it does not move. -->
        <div class="image">
            {#if url}<img src={url} alt={TabLook.name(path)} />{/if}
        </div>
    {/if}
    {#if set}<SetSteps {repoId} {path} {set} {active} />{/if}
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
