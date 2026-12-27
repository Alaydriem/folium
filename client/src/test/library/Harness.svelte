<script lang="ts">
    import { untrack } from "svelte";
    import { PhoneContext } from "../../components/phone/PhoneContext";
    import type { PhoneShell } from "../../components/phone/PhoneShell";
    import ArtifactScreen from "../../components/screens/ArtifactScreen.svelte";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";

    interface Props {
        services: ShellServices;
        path: string;
        active: boolean;
        phone?: PhoneShell;
    }
    let { services, path, active, phone }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        if (phone) PhoneContext.provide(phone);
    });
</script>

<ArtifactScreen repoId="sample" {path} {active} />
