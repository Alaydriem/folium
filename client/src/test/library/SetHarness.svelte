<script lang="ts">
    import { untrack } from "svelte";
    import { PhoneContext } from "../../components/phone/PhoneContext";
    import type { PhoneShell } from "../../components/phone/PhoneShell";
    import OverlayHost from "../../components/overlay/OverlayHost.svelte";
    import ScreenHost from "../../components/shell/ScreenHost.svelte";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";
    import { TabState } from "../../components/shell/TabState";
    import { OverlayContext } from "../../js/app/overlay/OverlayContext";

    // The screen of the active tab, made again when the tab moves, as the window does it.
    interface Props {
        services: ShellServices;
        phone?: PhoneShell;
    }
    let { services, phone }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        OverlayContext.provide(services.overlays);
        if (phone) PhoneContext.provide(phone);
    });

    const tabState = untrack(() => services.tabs.state);
    const tab = $derived($tabState.tabs.find((one) => one.id === $tabState.activeId));
    const target = $derived(TabState.target(tab));
</script>

{#if tab && target}
    {#key `${target.kind}\n${target.repoId}\n${target.path ?? ""}`}
        <ScreenHost tabId={tab.id} {target} active />
    {/key}
{/if}
<OverlayHost overlays={services.overlays} />
