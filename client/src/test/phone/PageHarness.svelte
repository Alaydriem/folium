<script lang="ts">
    import { untrack, type Component } from "svelte";
    import { OverlayContext } from "../../js/app/overlay/OverlayContext";
    import { PhoneContext } from "../../components/phone/PhoneContext";
    import type { PhoneShell } from "../../components/phone/PhoneShell";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";

    interface Props {
        services: ShellServices;
        phone: PhoneShell;
        page: Component<Record<string, unknown>>;
        props?: Record<string, unknown>;
    }
    let { services, phone, page: Page, props = {} }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        OverlayContext.provide(services.overlays);
        PhoneContext.provide(phone);
    });
</script>

<Page {...props} />
