<script lang="ts">
    import { untrack } from "svelte";
    import PhoneBottom from "../../components/phone/PhoneBottom.svelte";
    import { PhoneContext } from "../../components/phone/PhoneContext";
    import type { PhoneShell } from "../../components/phone/PhoneShell";
    import NoteScreen from "../../components/screens/NoteScreen.svelte";
    import { ScreenContext } from "../../components/shell/ScreenContext";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";
    import { OverlayContext } from "../../js/app/overlay/OverlayContext";

    // A note with the bar above the keyboard while the window is narrow, as in the shell.
    interface Props {
        services: ShellServices;
        phone: PhoneShell;
        repoId: string;
        path: string;
    }
    let { services, phone, repoId, path }: Props = $props();

    const small = untrack(() => {
        ShellContext.provide(services);
        OverlayContext.provide(services.overlays);
        PhoneContext.provide(phone);
        ScreenContext.provide(new ScreenContext(services, () => ({ tabId: "one", repoId, path })));
        return phone.narrow;
    });
</script>

<NoteScreen {repoId} {path} active />
{#if small}
    <PhoneBottom target={{ kind: "note", repoId, path }} editing />
{/if}
