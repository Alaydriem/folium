<script lang="ts">
    import { untrack } from "svelte";
    import OverlayHost from "../../components/overlay/OverlayHost.svelte";
    import ScreenHost from "../../components/shell/ScreenHost.svelte";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";
    import type { TabTarget } from "../../components/shell/TabTarget";
    import { OverlayContext } from "../../js/app/overlay/OverlayContext";

    // The screen of one tab, on a side that may or may not be in use.
    interface Props {
        services: ShellServices;
        tabId: string;
        target: TabTarget;
        shown: boolean;
        active: boolean;
    }
    let { services, tabId, target, shown, active }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        OverlayContext.provide(services.overlays);
    });

    // A test sets all props again at once. The screen must see a change of the two words only.
    const id = $derived(tabId);
    const to = $derived(target);
</script>

<ScreenHost tabId={id} target={to} {shown} {active} />
<OverlayHost overlays={services.overlays} />
