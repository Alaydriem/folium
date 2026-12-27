<script lang="ts">
    import { untrack } from "svelte";
    import NoteScreen from "../../components/screens/NoteScreen.svelte";
    import { ScreenContext } from "../../components/shell/ScreenContext";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";
    import { OverlayContext } from "../../js/app/overlay/OverlayContext";

    // A note in a window, with what it puts in the tab row.
    interface Props {
        services: ShellServices;
        repoId: string;
        path: string;
    }
    let { services, repoId, path }: Props = $props();

    const rowEnds = untrack(() => {
        ShellContext.provide(services);
        OverlayContext.provide(services.overlays);
        ScreenContext.provide(new ScreenContext(services, () => ({ tabId: "one", repoId, path })));
        return services.rowEnds;
    });
</script>

{@render $rowEnds["one"]?.()}
<NoteScreen {repoId} {path} active />
