<script lang="ts">
    import { untrack } from "svelte";
    import ScreenBar from "../../components/library/ScreenBar.svelte";
    import { PhoneContext } from "../../components/phone/PhoneContext";
    import type { PhoneShell } from "../../components/phone/PhoneShell";
    import ScreenHost from "../../components/shell/ScreenHost.svelte";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";
    import type { TabTarget } from "../../components/shell/TabTarget";
    import { OverlayContext } from "../../js/app/overlay/OverlayContext";

    // The screen of one tab on a phone, or the bar of its picture alone.
    interface Props {
        services: ShellServices;
        phone: PhoneShell;
        target: TabTarget;
        bar?: boolean;
    }
    let { services, phone, target, bar = false }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        OverlayContext.provide(services.overlays);
        PhoneContext.provide(phone);
    });
</script>

{#if bar}
    <ScreenBar repoId={target.repoId} path={target.path ?? ""} kind="Image" />
{:else}
    <ScreenHost tabId="one" {target} active />
{/if}
