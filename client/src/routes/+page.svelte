<script lang="ts">
    import AppShell from "../components/shell/AppShell.svelte";
    import { ShellServices } from "../components/shell/ShellServices";
    import { TauriWindow } from "../components/shell/TauriWindow";
    import { Api } from "../js/app/services/Api";
    import { ApiEvents } from "../js/app/services/ApiEvents";
    import PlatformDetector from "../js/app/utils/PlatformDetector";

    const platform = new PlatformDetector();
    const api = new Api();
    const services = new ShellServices(api, new ApiEvents(), new TauriWindow(api), {
        mac: platform.isMac(),
        mobile: platform.mobile(),
        openWith: platform.hasOpenWith(),
        windows: platform.hasWindowsTraits(),
    });
</script>

<AppShell {services} />
