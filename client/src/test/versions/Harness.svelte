<script lang="ts">
    import { untrack } from "svelte";
    import { PhoneContext } from "../../components/phone/PhoneContext";
    import type { PhoneShell } from "../../components/phone/PhoneShell";
    import VersionsScreen from "../../components/screens/VersionsScreen.svelte";
    import { ScreenContext } from "../../components/shell/ScreenContext";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";

    interface Props {
        services: ShellServices;
        path: string;
        phone?: PhoneShell;
    }
    let { services, path, phone }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        if (phone) PhoneContext.provide(phone);
        // The screen stands in the tab that is in use.
        ScreenContext.provide(
            new ScreenContext(services, () => ({
                tabId: services.tabs.activeTab()?.id ?? "one",
                repoId: "sample",
                path,
            })),
        );
    });
</script>

<VersionsScreen repoId="sample" {path} active />
