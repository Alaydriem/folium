<script lang="ts">
    import TroubleBar from "../look/rows/TroubleBar.svelte";
    import { ShellContext } from "./ShellContext";
    import { TroubleText } from "./TroubleText";

    interface Props {
        // The page must not move under a person who writes, so a new bar waits.
        typing?: boolean;
    }
    let { typing = false }: Props = $props();

    const services = ShellContext.use();
    const { repos, tabs } = services;
    const { repos: list, troubles } = repos;

    const found = $derived(
        $list.flatMap(({ id, name }) => {
            const trouble = $troubles[id];
            return trouble ? [{ id, name, trouble }] : [];
        }),
    );

    let shown = $state(false);
    $effect(() => {
        if (found.length === 0) shown = false;
        else if (!typing) shown = true;
    });

    function open(): void {
        const [first, second] = found;
        if (second) void services.openSettings(null, "notebooks");
        else void tabs.reveal({ kind: "sync", repoId: first.id });
    }
</script>

<!-- Always there, so that a screen reader hears of a bar that comes. -->
<div class="troubles" role="status">
    {#if shown && found.length > 0}
        <TroubleBar {...TroubleText.of(found)} onopen={open} />
    {/if}
</div>

<style>
    .troubles {
        flex: none;
        min-width: 0;
    }
</style>
