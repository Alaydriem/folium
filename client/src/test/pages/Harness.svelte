<script lang="ts">
    import { untrack, type Component } from "svelte";
    import { PhoneContext } from "../../components/phone/PhoneContext";
    import type { PhoneShell } from "../../components/phone/PhoneShell";
    import { ScreenContext } from "../../components/shell/ScreenContext";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";

    interface Props {
        services: ShellServices;
        screen: Component<any>;
        props: Record<string, unknown>;
        // For a screen inside the layout of a phone.
        phone?: PhoneShell;
    }
    let { services, screen: Screen, props, phone }: Props = $props();

    untrack(() => {
        if (phone) PhoneContext.provide(phone);
        ShellContext.provide(services);
        ScreenContext.provide(
            new ScreenContext(services, () => ({ tabId: "one", repoId: "sample", path: "" })),
        );
    });
</script>

<Screen {...props} />
