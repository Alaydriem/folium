<script lang="ts">
    import { untrack } from "svelte";
    import PhoneBar from "../../components/phone/PhoneBar.svelte";
    import { PhoneContext } from "../../components/phone/PhoneContext";
    import type { PhoneShell } from "../../components/phone/PhoneShell";
    import NoteScreen from "../../components/screens/NoteScreen.svelte";
    import { ScreenContext } from "../../components/shell/ScreenContext";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";
    import { OverlayContext } from "../../js/app/overlay/OverlayContext";

    // The top bar of a phone over the note that it names.
    interface Props {
        services: ShellServices;
        phone: PhoneShell;
        repoId: string;
        path: string;
    }
    let { services, phone, repoId, path }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        OverlayContext.provide(services.overlays);
        PhoneContext.provide(phone);
        ScreenContext.provide(new ScreenContext(services, () => ({ tabId: "one", repoId, path })));
    });
</script>

<PhoneBar target={{ kind: "note", repoId, path }} />
<NoteScreen {repoId} {path} active />
