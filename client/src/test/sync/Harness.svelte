<script lang="ts">
    import { untrack } from "svelte";
    import HistoryScreen from "../../components/screens/HistoryScreen.svelte";
    import SyncScreen from "../../components/screens/SyncScreen.svelte";
    import { ScreenContext } from "../../components/shell/ScreenContext";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";

    interface Props {
        services: ShellServices;
        history?: boolean;
    }
    let { services, history = false }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        // The screen stands in the tab that is in use.
        ScreenContext.provide(
            new ScreenContext(services, () => ({
                tabId: services.tabs.activeTab()?.id ?? "one",
                repoId: "sample",
                path: "",
            })),
        );
    });
</script>

{#if history}
    <HistoryScreen repoId="sample" path="" active />
{:else}
    <SyncScreen repoId="sample" path="" active />
{/if}
