<script lang="ts">
    import AppShell from "../components/shell/AppShell.svelte";
    import { ShellServices } from "../components/shell/ShellServices";
    import { TauriWindow } from "../components/shell/TauriWindow";
    import { Api } from "../js/app/services/Api";
    import { ApiEvents } from "../js/app/services/ApiEvents";
    import PlatformDetector from "../js/app/utils/PlatformDetector";

    const platform = new PlatformDetector();
    const services = new ShellServices(new Api(), new ApiEvents(), new TauriWindow(), {
        mac: platform.isMac(),
        mobile: platform.mobile(),
    });
</script>

<AppShell {services} />
