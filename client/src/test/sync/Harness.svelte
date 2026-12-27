<script lang="ts">
    import { untrack } from "svelte";
    import HistoryScreen from "../../components/screens/HistoryScreen.svelte";
    import SyncScreen from "../../components/screens/SyncScreen.svelte";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";

    interface Props {
        services: ShellServices;
        history?: boolean;
    }
    let { services, history = false }: Props = $props();

    untrack(() => ShellContext.provide(services));
</script>

{#if history}
    <HistoryScreen repoId="sample" path="" active />
{:else}
    <SyncScreen repoId="sample" path="" active />
{/if}
